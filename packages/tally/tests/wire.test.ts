import { describe, expect, it } from "vitest";
import { count, DEVICES, MAX_SECONDS, oneOf, seconds, versionOf } from "../src/index";

describe("the field validators", () => {
  it("clamps counts to whole numbers in range, junk to 0", () => {
    expect(count(3.6, 10)).toBe(4);
    expect(count(-2, 10)).toBe(0);
    expect(count(99, 10)).toBe(10);
    expect(count("5", 10)).toBe(0);
    expect(count(Number.NaN, 10)).toBe(0);
  });

  it("turns milliseconds into believable whole seconds", () => {
    expect(seconds(1499)).toBe(1);
    expect(seconds(-1)).toBe(0);
    expect(seconds(1e12)).toBe(MAX_SECONDS);
    expect(seconds(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("keeps only a member of the set, and never walks the prototype chain", () => {
    expect(oneOf("phone", DEVICES)).toBe("phone");
    expect(oneOf("constructor", DEVICES)).toBe("");
    expect(oneOf(7, DEVICES)).toBe("");
  });

  it("keeps only a version shaped like one", () => {
    expect(versionOf("0.4.81")).toBe("0.4.81");
    expect(versionOf("0.4")).toBe("");
    expect(versionOf("1.2.3; drop table")).toBe("");
    expect(versionOf("1".repeat(20) + ".1.1")).toBe("");
  });
});
