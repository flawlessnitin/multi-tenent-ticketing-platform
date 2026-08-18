// Verifies the full auth lifecycle against a running API.
// Usage: node scripts/verify-auth.mjs [baseUrl]
const BASE = process.argv[2] ?? "http://localhost:4000";
const email = `verify-${Date.now()}@example.com`;
const password = "Password@123";

let cookie = "";
const failures = [];

function check(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label} (got ${actual}, want ${expected})`);
  if (!ok) failures.push(label);
}

async function call(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(options.headers ?? {}),
    },
  });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((c) => c.startsWith("ticketing_session="));
  if (session) cookie = session.split(";")[0];
  return response;
}

check("health", (await call("/health")).status, 200);
check("session before login is 401", (await call("/auth/session")).status, 401);

check(
  "register",
  (await call("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password, firstName: "Ver", lastName: "Ify" }),
  })).status,
  201,
);

check(
  "duplicate register is 409",
  (await call("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password, firstName: "Ver", lastName: "Ify" }),
  })).status,
  409,
);

check(
  "login with wrong password is 401",
  (await call("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: "WrongPassword1" }),
  })).status,
  401,
);

const login = await call("/auth/login", {
  method: "POST",
  body: JSON.stringify({ email, password }),
});
check("login", login.status, 200);

const body = await login.json();
check("login returns the user", body.user?.email, email);
check("login never returns passwordHash", body.user?.passwordHash, undefined);

const session = await call("/auth/session");
check("session after login is 200", session.status, 200);
check("session returns the same user", (await session.json()).user?.email, email);

check("logout", (await call("/auth/logout", { method: "POST" })).status, 204);
check("session after logout is 401", (await call("/auth/session")).status, 401);

console.log(failures.length === 0 ? "\nALL CHECKS PASSED" : `\nFAILED: ${failures.join(", ")}`);
process.exit(failures.length === 0 ? 0 : 1);
