import { createDatabase } from "../db/index.js";
import {
  DEMO_USERNAME,
  clearDemo,
  demoMode,
  demoPassword,
  seedDemo,
  seedDemoMessages,
} from "../lib/demo.js";

// Demo data for class presentations.
//   npm run db:seed              add the demo students, threads, connections, and messages
//   npm run db:seed -- --reset   delete the demo accounts and add them again fresh
//   npm run db:seed -- --clear   delete the demo accounts only
//   npm run db:seed -- --if-demo only seed when DEMO_MODE=1 (used by render.yaml)

const args = new Set(process.argv.slice(2));
let db: ReturnType<typeof createDatabase> | undefined;
try {
  if (args.has("--if-demo") && !demoMode()) {
    console.log("DEMO_MODE isn't 1; skipping demo data.");
  } else {
    db = createDatabase(undefined, { statementTimeout: 0 });
    if (args.has("--clear")) {
      console.log(`Removed ${await clearDemo(db)} demo accounts.`);
    } else {
      const { created } = await seedDemo(db, { reset: args.has("--reset") });
      // Also fills in messages for demo data loaded before messages existed.
      const messages = await seedDemoMessages(db);
      console.log(
        created
          ? `Demo data added. Log in as ${DEMO_USERNAME} / ${demoPassword()} (every demo student uses that password).`
          : messages.created
            ? "Demo data is already loaded; added the demo messages."
            : "Demo data is already loaded. Use npm run db:seed -- --reset to start fresh.",
      );
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
