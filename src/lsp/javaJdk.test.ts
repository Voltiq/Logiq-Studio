import { describe, expect, it } from "vitest";
import { javaServerJdk, runtimeName } from "./javaJdk";
import type { Jdk } from "../lib/types";

const jdk = (major: number): Jdk => ({ home: `C:\\jdk-${major}`, version: `${major}.0.1`, major, vendor: "Test" });
// Newest first, as the app lists them.
const jdks = [jdk(25), jdk(21), jdk(17)];

describe("javaServerJdk", () => {
  it("runs JDT LS on the project's JDK when it is new enough", () => {
    expect(javaServerJdk(jdks, jdk(21).home, 21)).toEqual({ home: jdk(21).home });
    expect(javaServerJdk(jdks, "", 21)).toEqual({ home: jdk(25).home });
  });
  it("takes a newer JDK and keeps the project's as its runtime", () => {
    expect(javaServerJdk(jdks, jdk(17).home, 21)).toEqual({ home: jdk(25).home, project: jdk(17) });
    expect(javaServerJdk(jdks, jdk(21).home, 25)).toEqual({ home: jdk(25).home, project: jdk(21) });
  });
  it("has none when no JDK is new enough", () => {
    expect(javaServerJdk([jdk(21), jdk(17)], "", 25)).toBeNull();
  });
  it("tries a JDK chosen by its folder when its version isn't known", () => {
    expect(javaServerJdk([jdk(21)], "D:\\my-jdk", 25)).toEqual({ home: "D:\\my-jdk" });
  });
});

describe("runtimeName", () => {
  it("names versions as JDT LS does", () => {
    expect(runtimeName(8)).toBe("JavaSE-1.8");
    expect(runtimeName(17)).toBe("JavaSE-17");
  });
});
