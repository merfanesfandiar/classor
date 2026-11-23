import { hashPassword } from "../src/server/auth/password.ts";
import { createUser, findUserByEmail } from "../src/server/data/users.ts";

const DEMO_EMAIL = "demo@classor.local";

const password = process.env.SEED_PASSWORD;
if (!password || password.length < 8) {
  console.error(
    "SEED_PASSWORD (at least 8 characters) is required to seed the demo user.",
  );
  process.exit(1);
}

if (await findUserByEmail(DEMO_EMAIL)) {
  console.log(`Demo user ${DEMO_EMAIL} already exists; nothing to do.`);
} else {
  await createUser(DEMO_EMAIL, await hashPassword(password));
  console.log(`Created demo user ${DEMO_EMAIL} (dev only).`);
}
