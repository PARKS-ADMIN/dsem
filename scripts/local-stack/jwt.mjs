import crypto from "node:crypto";
const secret = process.argv[2]; const role = process.argv[3];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const h = b64({ alg: "HS256", typ: "JWT" });
const p = b64({ role, iss: "supabase-local", iat: 1765000000, exp: 2081000000 });
const s = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
console.log(`${h}.${p}.${s}`);
