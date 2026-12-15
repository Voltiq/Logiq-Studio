// Which JDK runs JDT LS: it may need a newer Java than the project uses.
import type { Jdk } from "../lib/types";

/** The name JDT LS gives a Java version among its runtimes. */
export function runtimeName(major: number): string {
  return major <= 8 ? `JavaSE-1.${major}` : `JavaSE-${major}`;
}

/**
 * Which JDK runs JDT LS, given the Java version it needs: the project's when it is new enough, else the newest
 * one that is (JDT LS then still compiles the project for the project's JDK). Null when none is new enough.
 */
export function javaServerJdk(jdks: Jdk[], projectHome: string, needs: number): { home: string; project?: Jdk } | null {
  const project = projectHome ? jdks.find((j) => j.home === projectHome) : jdks[0];
  if (project && project.major >= needs) return { home: project.home };
  const newer = jdks.find((j) => j.major >= needs);
  if (newer) return { home: newer.home, project };
  // A JDK chosen by its folder, of a version not known here: it may do.
  if (projectHome && !project) return { home: projectHome };
  return null;
}
