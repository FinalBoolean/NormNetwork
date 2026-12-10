import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../../middleware/auth.js";
import { HttpError } from "../../../middleware/errors.js";
import { context, wantsJson } from "../../app/request.js";
import { validateProfile } from "./validation.js";
import { isTheme } from "./theme.js";
import type { Profile, ProfileInput } from "./profile.js";
import { MIN_DATING_AGE } from "./companions/companions.js";
import { clearDating, companionData } from "./companions/queries.js";
import {
  PHOTO_URL,
  processPhoto,
  receivePhoto,
  uploadError,
} from "./photo.js";

// Keep the contributor's authenticated profile CRUD, using the app's shared DB.
export const profilesRouter = Router();
profilesRouter.use(requireAuth);

function renderProfile(
  res: Response,
  profile: Profile | null,
  editingProfile = false,
  values?: Record<string, string>,
  errors?: Record<string, string>,
  notice?: string,
  companions?: Awaited<ReturnType<typeof companionData>>,
) {
  res.render("pages/profile", {
    title: "Your profile",
    profile,
    editingProfile,
    values,
    errors,
    notice,
    ...companions,
  });
}

// ?saved=... and ?removed=... after a redirect
const NOTICES: Record<string, Record<string, string>> = {
  saved: {
    "1": "Profile saved.",
    companions: "Saved what you're looking for.",
    friends: "Friend profile saved.",
    study: "Study partner profile saved.",
    gaming: "Gaming partner profile saved.",
    dating: "Dating preferences saved.",
    paused: "Profile paused. Nobody else can find you until you resume it.",
    resumed: "Welcome back. Your profile is visible again.",
    theme: "Theme saved.",
  },
  deleted: {
    "1": "Your profile was deleted. Your account is still here if you want to start fresh.",
  },
  removed: {
    friends: "Friend profile removed.",
    study: "Study partner profile removed.",
    gaming: "Gaming partner profile removed.",
    dating: "Dating preferences removed.",
  },
};

function noticeFor(query: Request["query"]) {
  for (const [param, messages] of Object.entries(NOTICES)) {
    const key = query[param];
    if (typeof key === "string" && Object.hasOwn(messages, key))
      return messages[key];
  }
  return undefined;
}

function submitted(value: unknown) {
  const raw = Array.isArray(value) ? value.at(-1) : value;
  if (
    typeof raw === "string" ||
    typeof raw === "number" ||
    typeof raw === "boolean"
  )
    return String(raw);
  return undefined;
}

function invalid(
  req: Request,
  res: Response,
  errors: Record<string, string>,
  profile: Profile | null,
  status = 400,
) {
  if (wantsJson(req)) return res.status(status).json({ errors });
  const values: Record<string, string> = {};
  for (const key of [
    "age",
    "class",
    "gender",
    "major",
    "bio",
    "pronouns",
    "profile_picture",
    "visibility",
    "show_age",
    "show_gender",
    "show_bio",
  ]) {
    const value = submitted(req.body?.[key]);
    if (value !== undefined) values[key] = value;
  }
  res.status(status);
  renderProfile(res, profile, true, values, errors);
}

profilesRouter.get("/", async (req, res) => {
  const { db, userId } = context(req);
  const profile = await db
    .selectFrom("profiles")
    .selectAll()
    .where("user_id", "=", userId)
    .executeTakeFirst();
  res.vary("Accept");
  res.set("Cache-Control", "no-store");
  if (wantsJson(req))
    return profile
      ? res.json(profile)
      : res.status(404).json({ error: "Profile not found" });
  const editing = !profile || req.query.edit === "1";
  renderProfile(
    res,
    profile ?? null,
    req.query.edit === "1",
    undefined,
    undefined,
    noticeFor(req.query),
    editing ? undefined : await companionData(db, userId),
  );
});

profilesRouter.get("/photo", async (req, res) => {
  const { db, userId } = context(req);
  const photo = await db
    .selectFrom("profile_photos")
    .innerJoin("profiles", "profiles.id", "profile_photos.profile_id")
    .select("profile_photos.image")
    .where("profiles.user_id", "=", userId)
    .where("profiles.profile_picture", "=", PHOTO_URL)
    .executeTakeFirst();
  if (!photo) throw new HttpError(404, "Profile photo not found");
  res.set({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.type("image/webp").send(Buffer.from(photo.image));
});

profilesRouter.post("/photo", async (req, res) => {
  const { db, userId } = context(req);
  const existing = await db
    .selectFrom("profiles")
    .selectAll()
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!existing)
    throw new HttpError(409, "Save your profile before uploading a photo.");
  let image: Buffer;
  try {
    await new Promise<void>((resolve, reject) =>
      receivePhoto(req, res, (error) =>
        error ? reject(uploadError(error)) : resolve(),
      ),
    );
    if (!req.file) throw new HttpError(400, "Choose a photo to upload.");
    image = await processPhoto(req.file.buffer);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (wantsJson(req))
      return res
        .status(error.status)
        .json({ errors: { photo: error.message } });
    res.status(error.status);
    return renderProfile(res, existing, false, undefined, {
      photo: error.message,
    });
  }
  await db.transaction().execute(async (trx) => {
    // Lock the profile so concurrent replacements/deletions remain atomic.
    const profile = await trx
      .selectFrom("profiles")
      .select("id")
      .where("user_id", "=", userId)
      .forUpdate()
      .executeTakeFirst();
    if (!profile) throw new HttpError(404, "Profile not found");
    await trx
      .insertInto("profile_photos")
      .values({ profile_id: profile.id, image })
      .onConflict((oc) => oc.column("profile_id").doUpdateSet({ image }))
      .execute();
    await trx
      .updateTable("profiles")
      .set({ profile_picture: PHOTO_URL })
      .where("id", "=", profile.id)
      .execute();
  });
  if (wantsJson(req)) return res.json({ profile_picture: PHOTO_URL });
  res.redirect(303, "/profile?saved=1");
});

profilesRouter.post("/", async (req, res) => {
  const { db, userId } = context(req);
  const { values, errors } = validateProfile(req.body);
  if (Object.keys(errors).length) return invalid(req, res, errors, null);
  // The unique user_id constraint also handles simultaneous create requests.
  const profile = await db
    .insertInto("profiles")
    .values({ ...(values as ProfileInput), user_id: userId })
    .onConflict((oc) => oc.column("user_id").doNothing())
    .returningAll()
    .executeTakeFirst();
  if (!profile)
    return invalid(
      req,
      res,
      { form: "Profile already exists. Open your profile to edit it." },
      null,
      409,
    );
  if (wantsJson(req)) return res.status(201).json(profile);
  // Next step for a new profile: choose what you're looking for.
  res.redirect(303, "/profile/companions?welcome=1");
});

// HTML forms use POST /edit; API clients keep the original PATCH /profile.
async function updateProfile(req: Request, res: Response) {
  const { db, userId } = context(req);
  const existing = await db
    .selectFrom("profiles")
    .selectAll()
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!existing) throw new HttpError(404, "Profile not found");
  const { values, errors } = validateProfile(req.body, true);
  if (Object.keys(errors).length) return invalid(req, res, errors, existing);
  const profile = await db.transaction().execute(async (trx) => {
    const updated = await trx
      .updateTable("profiles")
      .set(values)
      .where("user_id", "=", userId)
      .returningAll()
      .executeTakeFirst();
    // Dating is 18+ only, so an age below that turns it off.
    if (updated && updated.age < MIN_DATING_AGE)
      await clearDating(trx, userId);
    return updated;
  });
  if (!profile) throw new HttpError(404, "Profile not found");
  if (wantsJson(req)) return res.json(profile);
  res.redirect(303, "/profile?saved=1");
}
profilesRouter.patch("/", updateProfile);
profilesRouter.post("/edit", updateProfile);

// Pausing hides the profile from every other student and keeps every setting.
async function setPaused(req: Request, res: Response, paused: boolean) {
  const { db, userId } = context(req);
  const profile = await db
    .updateTable("profiles")
    .set({ paused })
    .where("user_id", "=", userId)
    .returning("paused")
    .executeTakeFirst();
  if (!profile) throw new HttpError(404, "Profile not found");
  if (wantsJson(req)) return res.json({ paused: profile.paused });
  res.redirect(303, `/profile?saved=${paused ? "paused" : "resumed"}`);
}
// Color theme: system (follow the device), light, or dark. Saved on the account,
// so it works before a profile exists and on every device.
profilesRouter.post("/theme", async (req, res) => {
  const { db, userId } = context(req);
  const theme = submitted(req.body?.theme);
  if (!isTheme(theme)) throw new HttpError(400, "Choose Match my device, Light, or Dark.");
  await db.updateTable("users").set({ theme }).where("id", "=", userId).execute();
  if (wantsJson(req)) return res.json({ theme });
  res.redirect(303, "/profile?saved=theme");
});

profilesRouter.post("/pause", (req, res) => setPaused(req, res, true));
profilesRouter.post("/resume", (req, res) => setPaused(req, res, false));

// HTML form version of DELETE /profile. Typing your username confirms it.
profilesRouter.post("/delete", async (req, res) => {
  const { db, userId } = context(req);
  const existing = await db
    .selectFrom("profiles")
    .selectAll()
    .where("user_id", "=", userId)
    .executeTakeFirst();
  if (!existing) throw new HttpError(404, "Profile not found");
  const username = req.user!.username;
  const typed = submitted(req.body?.confirm)?.trim() ?? "";
  if (typed.toLowerCase() !== username.toLowerCase()) {
    res.status(400);
    return renderProfile(
      res,
      existing,
      false,
      undefined,
      { delete: `Type your username, ${username}, to delete your profile.` },
      undefined,
      await companionData(db, userId),
    );
  }
  await db.deleteFrom("profiles").where("user_id", "=", userId).execute();
  res.redirect(303, "/profile?deleted=1");
});

profilesRouter.delete("/", async (req, res) => {
  const { db, userId } = context(req);
  const profile = await db
    .deleteFrom("profiles")
    .where("user_id", "=", userId)
    .returningAll()
    .executeTakeFirst();
  if (!profile) return res.status(404).json({ error: "Profile not found" });
  return res.json({ message: "Profile deleted", profile });
});
