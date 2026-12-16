import type { RepositoryIdentity, SourceControlDiscoveryResult } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { findForkProject, isForkOwner } from "./logic";

function discovery(kind: "github" | "gitlab", account: string | null) {
  return {
    versionControlSystems: [],
    sourceControlProviders: [
      { kind, auth: { status: "authenticated", account: Option.fromNullishOr(account) } },
    ],
  } as unknown as SourceControlDiscoveryResult;
}

function project(id: string, key: string | null, updatedAt: string) {
  const [, owner, name] = key?.split("/") ?? [];
  const repositoryIdentity =
    key === null
      ? null
      : ({ canonicalKey: key, provider: "github", owner, name } as RepositoryIdentity);
  return { id, repositoryIdentity, updatedAt };
}

describe("fork CI fix button", () => {
  it("shows only to a server signed in to GitHub as the fork owner", () => {
    expect(isForkOwner(discovery("github", "playcations"))).toBe(true);
    expect(isForkOwner(discovery("github", "someone-else"))).toBe(false);
    expect(isForkOwner(discovery("github", null))).toBe(false);
    expect(isForkOwner(discovery("gitlab", "playcations"))).toBe(false);
    expect(isForkOwner(null)).toBe(false);
  });

  it("starts the fix in the most recently active T3 Code checkout", () => {
    const projects = [
      project("other", "github.com/someone/else", "2026-12-16T12:00:00.000Z"),
      project("upstream", "github.com/pingdotgg/t3code", "2026-12-15T12:00:00.000Z"),
      project("fork", "github.com/playcations/t3code", "2026-12-16T09:00:00.000Z"),
      project("plain", null, "2026-12-16T13:00:00.000Z"),
    ];
    expect(findForkProject(projects)?.id).toBe("fork");
    expect(findForkProject(projects.slice(0, 1))).toBeNull();
  });
});
