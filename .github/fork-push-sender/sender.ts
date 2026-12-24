// oxlint-disable effecttsgo/node-builtin-import -- A local service reads and writes its private files.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeSocket from "@effect/platform-node/NodeSocket";
import { AuthAccessTokenType } from "@t3tools/contracts/auth";
import type { OrchestrationProjectShell } from "@t3tools/contracts/orchestrationProject";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import type {
  RelayAgentActivityState,
  RelayAgentAwarenessPreferences,
} from "@t3tools/contracts/relay";
import { WS_METHODS, WsRpcGroup } from "@t3tools/contracts/rpc";
import { projectThreadAwarenessV2 } from "@t3tools/shared/agentAwareness";
import { resolveRemotePairingTarget } from "@t3tools/shared/remote";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";

// By path: this folder borrows the relay's node_modules, and the relay doesn't depend on client-runtime.
import {
  exchangeRemoteDpopAccessToken,
  resolveRemoteDpopWebSocketConnectionUrl,
} from "../../packages/client-runtime/src/authorization/index.ts";
import { appendOrchestrationProtocol } from "../../packages/client-runtime/src/connection/compatibility.ts";
import { DpopProof } from "../../packages/client-runtime/src/relay/index.ts";
import * as RelayConfiguration from "../../infra/relay/src/Config.ts";
import {
  androidActivityData,
  androidRecipientData,
  fitFcmData,
} from "../../infra/relay/src/agentActivity/fcmPayloads.ts";
import * as FcmAssertionSigner from "../../infra/relay/src/agentActivity/FcmAssertionSigner.ts";
import * as FcmClient from "../../infra/relay/src/agentActivity/FcmClient.ts";
import { shouldAlertForActivity } from "../../infra/relay/src/agentActivity/agentActivityAlerts.ts";
import {
  makeAggregateState,
  statusForPhase,
} from "../../infra/relay/src/agentActivity/agentActivityAggregate.ts";
import { notificationForActivity } from "../../infra/relay/src/agentActivity/agentActivityPayloads.ts";
import * as WebCrypto from "../../infra/relay/src/WebCrypto.ts";

const HOME =
  process.env.T3CODE_PUSH_SENDER_HOME ??
  NodePath.join(NodeOS.homedir(), ".local/share/t3code-push-sender");
const MACHINES = NodePath.join(HOME, "machines");
const CLIENT_LABEL = `Push sender (${NodeOS.hostname()})`;
const RENEW_BEFORE_MS = 30 * 60 * 1000;
// A machine that is asleep or offline is retried at this pace until it answers.
const RECONNECT = Schedule.exponential("5 seconds").pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, Duration.minutes(5))),
  ),
);
const EXIT_UNREGISTERED = 3;

const Device = Schema.Struct({
  token: Schema.NonEmptyString,
  deviceId: Schema.NonEmptyString,
  userId: Schema.NonEmptyString,
  packageName: Schema.NonEmptyString,
  appVersion: Schema.optional(Schema.NullOr(Schema.String)),
  preferences: Schema.optional(
    Schema.Struct({
      notifyOnApproval: Schema.optional(Schema.Boolean),
      notifyOnInput: Schema.optional(Schema.Boolean),
      notifyOnCompletion: Schema.optional(Schema.Boolean),
      notifyOnFailure: Schema.optional(Schema.Boolean),
    }),
  ),
});
type Device = typeof Device.Type;

const PrivateJwk = Schema.Struct({
  kty: Schema.Literal("EC"),
  crv: Schema.Literal("P-256"),
  x: Schema.NonEmptyString,
  y: Schema.NonEmptyString,
  d: Schema.NonEmptyString,
});

const Machine = Schema.Struct({
  httpBaseUrl: Schema.NonEmptyString,
  wsBaseUrl: Schema.NonEmptyString,
  privateJwk: PrivateJwk,
  accessToken: Schema.NonEmptyString,
  expiresAtMs: Schema.Number,
});
type Machine = typeof Machine.Type;

class SenderFileError extends Schema.TaggedError<SenderFileError>()("SenderFileError", {
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Could not use ${this.path}`;
  }
}

class SenderUsageError extends Schema.TaggedError<SenderUsageError>()("SenderUsageError", {
  detail: Schema.String,
}) {
  override get message() {
    return this.detail;
  }
}

class SenderUnregisteredDeviceError extends Schema.TaggedError<SenderUnregisteredDeviceError>()(
  "SenderUnregisteredDeviceError",
  {},
) {
  override get message() {
    return "Firebase no longer knows this phone's push token. Copy notification diagnostics again and replace device.json.";
  }
}

class SenderStreamEndedError extends Schema.TaggedError<SenderStreamEndedError>()(
  "SenderStreamEndedError",
  {},
) {
  override get message() {
    return "The machine closed its thread stream";
  }
}

const isUnregistered = Schema.is(SenderUnregisteredDeviceError);
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const cryptoLayer = Layer.mergeAll(SecureRandom.layerWebCrypto, Digest.layerWebCrypto);

const machinePath = (name: string) => NodePath.join(MACHINES, `${name}.json`);

const readFile = (path: string) =>
  Effect.tryPromise({
    try: () => NodeFSP.readFile(path, "utf8"),
    catch: (cause) => new SenderFileError({ path, cause }),
  });

const readMachine = (name: string) =>
  readFile(machinePath(name)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Machine))),
    Effect.mapError((cause) => new SenderFileError({ path: machinePath(name), cause })),
  );

const readDevice = (path: string) =>
  readFile(path).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Device))),
    Effect.mapError((cause) => new SenderFileError({ path, cause })),
  );

// Machine files hold a signing key and a session token, so only the owner may read them.
const writeMachine = (name: string, machine: Machine) =>
  Effect.tryPromise({
    try: async () => {
      await NodeFSP.mkdir(MACHINES, { recursive: true, mode: 0o700 });
      const temporary = `${machinePath(name)}.${process.pid}.tmp`;
      await NodeFSP.writeFile(temporary, `${encodeJson(machine)}\n`, { mode: 0o600 });
      await NodeFSP.rename(temporary, machinePath(name));
    },
    catch: (cause) => new SenderFileError({ path: machinePath(name), cause }),
  });

const proofKey = (jwk: typeof PrivateJwk.Type) =>
  Effect.promise(() =>
    globalThis.crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
      "sign",
    ]),
  ).pipe(
    Effect.map((key): DpopProof.DpopProofKey => ({
      publicJwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
      sign: (input) =>
        Effect.tryPromise({
          try: async () =>
            new Uint8Array(
              await globalThis.crypto.subtle.sign(
                { name: "ECDSA", hash: "SHA-256" },
                key,
                new Uint8Array(input),
              ),
            ),
          catch: (cause) =>
            new DpopProof.DpopProofError({ message: "Could not sign a DPoP proof", cause }),
        }),
    })),
  );

const tokenProof = (httpBaseUrl: string, key: DpopProof.DpopProofKey) => {
  const url = new URL(httpBaseUrl);
  url.pathname = "/oauth/token";
  url.search = "";
  url.hash = "";
  return DpopProof.createProof({ method: "POST", url: url.toString(), key });
};

const pair = Effect.fn("pushSender.pair")(function* (
  name: string,
  pairingUrl: string,
  urlOverride: string | undefined,
) {
  if (!/^[a-z0-9-]+$/.test(name)) {
    return yield* new SenderUsageError({ detail: "Machine names use a-z, 0-9 and -." });
  }
  const target = resolveRemotePairingTarget({ pairingUrl });
  const httpBaseUrl = urlOverride ?? target.httpBaseUrl;
  const wsBaseUrl = urlOverride ? urlOverride.replace(/^http/, "ws") : target.wsBaseUrl;
  const generated = yield* Effect.promise(() =>
    globalThis.crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]),
  );
  const privateJwk = yield* Effect.promise(() =>
    globalThis.crypto.subtle.exportKey("jwk", generated.privateKey),
  ).pipe(Effect.flatMap(Schema.decodeUnknownEffect(PrivateJwk)));
  const access = yield* exchangeRemoteDpopAccessToken({
    httpBaseUrl,
    credential: target.credential,
    scopes: ["orchestration:read"],
    clientMetadata: { label: CLIENT_LABEL, deviceType: "bot" },
    dpopProof: yield* tokenProof(httpBaseUrl, yield* proofKey(privateJwk)),
  });
  const now = yield* Clock.currentTimeMillis;
  yield* writeMachine(name, {
    httpBaseUrl,
    wsBaseUrl,
    privateJwk,
    accessToken: access.access_token,
    expiresAtMs: now + access.expires_in * 1000,
  });
  yield* Effect.logInfo(`Paired ${name} at ${httpBaseUrl} with read-only access.`);
});

// Paired DPoP sessions renew in place while used, so the sender never needs pairing again.
const renewIfDue = Effect.fn("pushSender.renewIfDue")(function* (name: string) {
  const machine = yield* readMachine(name);
  const now = yield* Clock.currentTimeMillis;
  if (machine.expiresAtMs - now > RENEW_BEFORE_MS) return machine;
  const access = yield* exchangeRemoteDpopAccessToken({
    httpBaseUrl: machine.httpBaseUrl,
    credential: machine.accessToken,
    credentialType: AuthAccessTokenType,
    dpopProof: yield* tokenProof(machine.httpBaseUrl, yield* proofKey(machine.privateJwk)),
  });
  const renewed: Machine = {
    ...machine,
    accessToken: access.access_token,
    expiresAtMs: now + access.expires_in * 1000,
  };
  yield* writeMachine(name, renewed);
  return renewed;
});

const preferencesFor = (device: Device): RelayAgentAwarenessPreferences => ({
  notificationsEnabled: true,
  liveActivitiesEnabled: true,
  notifyOnApproval: device.preferences?.notifyOnApproval ?? true,
  notifyOnInput: device.preferences?.notifyOnInput ?? true,
  notifyOnCompletion: device.preferences?.notifyOnCompletion ?? true,
  notifyOnFailure: device.preferences?.notifyOnFailure ?? true,
});

// Mirrors FcmDeliveries.androidAlertForState, whose module also loads the relay's database.
const alertForState = (
  state: RelayAgentActivityState,
  preferences: RelayAgentAwarenessPreferences,
  nowMs: number,
) => {
  if (!shouldAlertForActivity({ ...state, preferences, nowMs })) return null;
  const notification = notificationForActivity({ ...state, status: statusForPhase(state.phase) });
  return {
    alert_id: encodeJson([state.environmentId, state.threadId, state.phase, state.updatedAt]),
    alert_group: encodeJson([state.environmentId, state.threadId]),
    alert_title: notification.title,
    alert_body: notification.body,
    alert_path: notification.deepLink,
  };
};

// Thread states change `updatedAt` on every update; only the rest decides whether to push.
const statesKey = (states: ReadonlyArray<RelayAgentActivityState>) =>
  encodeJson(
    states
      .map(({ updatedAt: _updatedAt, ...rest }) => rest)
      .toSorted((a, b) => a.threadId.localeCompare(b.threadId)),
  );

const watch = Effect.fn("pushSender.watch")(function* () {
  const device = yield* readDevice(NodePath.join(HOME, "device.json"));
  const names = yield* Effect.tryPromise({
    try: () => NodeFSP.readdir(MACHINES),
    catch: (cause) => new SenderFileError({ path: MACHINES, cause }),
  }).pipe(
    Effect.map((files) =>
      files.filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5)),
    ),
  );
  if (names.length === 0) {
    return yield* new SenderUsageError({ detail: "No machines are paired yet." });
  }
  const preferences = preferencesFor(device);
  const sender = yield* FcmClient.FcmClient;
  const lock = yield* Semaphore.make(1);
  // Renewal replaces the token, so a second renewal racing it would present a spent one.
  const renewLock = yield* Semaphore.make(1);
  const renew = (name: string) => renewLock.withPermit(renewIfDue(name));
  const statesByMachine = new Map<string, Map<string, RelayAgentActivityState>>();
  let lastSentKey = statesKey([]);
  let previouslyActive = false;

  const publish = (
    machine: string,
    next: Map<string, RelayAgentActivityState> | null,
    changed: RelayAgentActivityState | null,
  ) =>
    lock.withPermit(
      Effect.gen(function* () {
        const previous = changed ? statesByMachine.get(machine)?.get(changed.threadId) : undefined;
        if (next === null) statesByMachine.delete(machine);
        else statesByMachine.set(machine, next);
        const now = yield* Clock.currentTimeMillis;
        const alert =
          changed && changed.phase !== previous?.phase
            ? alertForState(changed, preferences, now)
            : null;
        const all = [...statesByMachine.values()].flatMap((states) => [...states.values()]);
        const aggregate = makeAggregateState({
          activeStates: all,
          terminalState: null,
          nowMs: now,
        });
        const active = (aggregate?.activeCount ?? 0) > 0;
        const key = statesKey(all);
        if (!alert && (key === lastSentKey || (!active && !previouslyActive))) {
          lastSentKey = key;
          return;
        }
        const result = yield* sender
          .send({
            token: device.token,
            packageName: device.packageName,
            alert: alert !== null,
            data: fitFcmData({
              t3_kind: "agent_activity",
              ...androidRecipientData(device.userId, device.deviceId, device.appVersion ?? null),
              updated_at: String(now),
              ...androidActivityData(aggregate),
              ...alert,
            }),
          })
          .pipe(
            // A failed send is retried by the next change instead of dropping the machine.
            Effect.catch((error) =>
              Effect.logWarning(`Firebase send failed: ${error.message}`).pipe(Effect.as(null)),
            ),
          );
        if (result === null) return;
        if (result.unregistered) return yield* new SenderUnregisteredDeviceError({});
        lastSentKey = key;
        previouslyActive = active;
        yield* Effect.logInfo(
          alert
            ? `Sent ${changed?.phase ?? "update"} alert from ${machine}.`
            : `Sent activity update (${String(aggregate?.activeCount ?? 0)} active).`,
        );
      }),
    );

  const connectOnce = Effect.fn("pushSender.connectOnce")(function* (name: string) {
    const machine = yield* renew(name);
    const key = yield* proofKey(machine.privateJwk);
    const socketUrl = yield* resolveRemoteDpopWebSocketConnectionUrl({
      wsBaseUrl: machine.wsBaseUrl,
      httpBaseUrl: machine.httpBaseUrl,
      accessToken: machine.accessToken,
      createProof: (input) =>
        DpopProof.createProof({ ...input, key }).pipe(Effect.provide(cryptoLayer)),
      clientMetadata: { label: CLIENT_LABEL, deviceType: "bot" },
    });
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        Socket.layerWebSocket(appendOrchestrationProtocol(socketUrl)).pipe(
          Layer.provide(NodeSocket.layerWebSocketConstructor),
        ),
      ),
      Layer.provide(RpcSerialization.layerJson),
    );
    return yield* Effect.gen(function* () {
      const rpc = yield* RpcClient.make(WsRpcGroup);
      const config = yield* rpc[WS_METHODS.serverGetConfig]({});
      const environmentId = config.environment.environmentId;
      const projects = new Map<string, OrchestrationProjectShell>();
      const threads = new Map<string, OrchestrationV2ThreadShell>();
      yield* Effect.logInfo(`Watching ${name}.`);
      yield* rpc[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({}).pipe(
        Stream.runForEach((item) => {
          switch (item.kind) {
            case "synchronized":
              return Effect.void;
            case "snapshot":
              // Refreshes some projects' repository identity only; its empty thread list isn't real.
              if (item.resolvedRepositoryIdentityRoots !== undefined) return Effect.void;
              projects.clear();
              threads.clear();
              for (const project of item.snapshot.projects) projects.set(project.id, project);
              for (const thread of item.snapshot.threads) threads.set(thread.id, thread);
              break;
            case "project.updated":
              projects.set(item.project.id, item.project);
              break;
            case "project.removed":
              projects.delete(item.projectId);
              break;
            case "thread.updated":
              threads.set(item.thread.id, item.thread);
              break;
            case "thread.removed":
              threads.delete(item.threadId);
              break;
          }
          const next = new Map<string, RelayAgentActivityState>();
          for (const thread of threads.values()) {
            const project = projects.get(thread.projectId);
            if (!project || thread.archivedAt) continue;
            const state = projectThreadAwarenessV2({ environmentId, project, thread });
            if (state) next.set(thread.id, state);
          }
          const changed = item.kind === "thread.updated" ? next.get(item.thread.id) : undefined;
          return publish(name, next, changed ?? null);
        }),
      );
      return yield* new SenderStreamEndedError({});
    }).pipe(Effect.provide(protocol));
  }, Effect.scoped);

  const watchMachine = (name: string) =>
    connectOnce(name).pipe(
      Effect.tapError((error) =>
        isUnregistered(error)
          ? Effect.void
          : Effect.logWarning(`${name} disconnected: ${error.message}`).pipe(
              Effect.andThen(publish(name, null, null)),
            ),
      ),
      // oxlint-disable-next-line t3code/no-unbounded-retry -- A sleeping machine is retried for as long as the service runs.
      Effect.retry({ while: (error) => !isUnregistered(error), schedule: RECONNECT }),
    );

  const keepSessionsAlive = Effect.forEach(names, (name) =>
    renew(name).pipe(
      Effect.catch((error) => Effect.logWarning(`Could not renew ${name}: ${error.message}`)),
    ),
  ).pipe(Effect.repeat(Schedule.spaced(Duration.minutes(10))));

  return yield* Effect.raceFirst(
    Effect.forEach(names, watchMachine, { concurrency: "unbounded", discard: true }),
    keepSessionsAlive.pipe(Effect.andThen(Effect.never)),
  );
});

const fcmLayer = Layer.unwrap(
  readFile(NodePath.join(HOME, "service-account.json")).pipe(
    Effect.map((credentials) =>
      FcmClient.layer.pipe(
        Layer.provide(
          FcmAssertionSigner.layer.pipe(
            Layer.provide(Layer.succeed(WebCrypto.WebCrypto, { subtle: globalThis.crypto.subtle })),
          ),
        ),
        Layer.provide(
          Layer.succeed(RelayConfiguration.RelayConfiguration, {
            relayIssuer: "http://localhost",
            apns: null,
            fcmServiceAccount: Redacted.make(credentials),
            clerkSecretKey: Redacted.make(""),
            clerkPublishableKey: "",
            clerkJwtAudience: "",
            apnsDeliveryJobSigningSecret: Redacted.make(""),
            cloudMintPrivateKey: Redacted.make(""),
            cloudMintPublicKey: "",
            managedEndpointBaseDomain: undefined,
            managedEndpointNamespace: undefined,
            managedEndpointConnectorTokenKey: Redacted.make(""),
          }),
        ),
      ),
    ),
  ),
);

const USAGE = `Usage:
  sender pair <name> <pairing-link> [--url <http-base-url>]
  sender watch
Files live in ${HOME}: service-account.json, device.json (the "pushSender" object from
Copy notification diagnostics) and machines/<name>.json (written by pair).`;

const main = Effect.gen(function* () {
  const [command, ...args] = process.argv.slice(2);
  if (command === "pair" && args[0] && args[1]) {
    const urlIndex = args.indexOf("--url");
    return yield* pair(args[0], args[1], urlIndex === -1 ? undefined : args[urlIndex + 1]);
  }
  if (command === "watch") {
    return yield* watch().pipe(Effect.provide(fcmLayer));
  }
  return yield* new SenderUsageError({ detail: USAGE });
}).pipe(Effect.provide(Layer.mergeAll(FetchHttpClient.layer, cryptoLayer)));

NodeRuntime.runMain(
  main.pipe(
    // Socket and HTTP causes can carry credential headers; print only the message.
    Effect.tapError((error) => Effect.logError(error.message)),
    Effect.catchIf(isUnregistered, () =>
      Effect.sync(() => {
        process.exitCode = EXIT_UNREGISTERED;
      }),
    ),
  ),
  { disableErrorReporting: true },
);
