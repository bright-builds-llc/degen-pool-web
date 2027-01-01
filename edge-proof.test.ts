import { expect, test } from "bun:test";
import { parseAccess, selectProof } from "./edge-proof";

const origin = "https://dexample.cloudfront.net";
const cookies = {
  "CloudFront-Policy": "policy-~_",
  "CloudFront-Signature": "signature",
  "CloudFront-Key-Pair-Id": "key",
  "CloudFront-Hash-Algorithm": "SHA256",
};

test("the browser receives secure, HTTP-only cookies on the exact distribution", () => {
  const { jar } = parseAccess({ origin, cookies });
  expect(jar).toHaveLength(4);
  for (const item of jar) {
    expect(item).toMatchObject({ url: `${origin}/`, secure: true, httpOnly: true, sameSite: "Strict" });
    expect(item).not.toHaveProperty("domain");
  }
});

for (const target of [
  "http://dexample.cloudfront.net",
  "https://dexample.cloudfront.net.example.org",
  "https://dexample.cloudfront.net:8443",
  "https://dexample.cloudfront.net/path",
  "https://example.org@dexample.cloudfront.net",
]) {
  test(`do not forward viewer credentials to ${target}`, () => {
    expect(() => parseAccess({ origin: target, cookies })).toThrow();
  });
}

test("the viewer refuses to install unrelated cookies", () => {
  const access = { origin, cookies: { ...cookies, other: "test" } };
  expect(() => parseAccess(access)).toThrow();
});

test("the viewer refuses an incomplete cookie set", () => {
  const access = { origin, cookies: { "CloudFront-Signature": "test" } };
  expect(() => parseAccess(access)).toThrow();
});

test("the viewer refuses cookie value injection", () => {
  const access = { origin, cookies: { ...cookies, "CloudFront-Signature": "test;other=private" } };
  expect(() => parseAccess(access)).toThrow();
});

test("the default proof uses regtest", () => {
  expect(selectProof([])).toEqual({ network: "regtest", delayed: false });
});
test("an explicit private flag selects a mainnet proof", () => {
  expect(selectProof(["--private-mainnet"])).toEqual({ network: "mainnet", delayed: false });
});
test("no stale cold start is allowed for mainnet", () => {
  expect(() => selectProof(["--private-mainnet", "--delayed"])).toThrow();
});
test("unrecognized proof arguments fail closed", () => {
  expect(() => selectProof(["--mainnet"])).toThrow();
});
