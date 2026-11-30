import { Router, type Request, type Response } from "express";
import type { Kysely } from "kysely";
import type { Database } from "../db/types.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";


// Discussion threads and replies. Tables: threads, threads_reply
export const threadsRouter = Router();

threadsRouter.get("/", (_req, res) => {
  res.render("pages/threads", {
    title: "Threads",
    description: "Start a discussion or reply to one.",
  });
});

type Db = Kysely<Database>;

export function createThreadsRouter(db: Db) {
  const threadsRouter = Router();

  //must be logged in
  threadsRouter.use(requireAuth)

  threadsRouter.get("/", async (req: Request, res: Response) => {
    const threads = await db
      .selectFrom("threads")
      .selectAll()
      .orderBy("created_at", "desc")
      .execute();

    res.status(200).json({
      success: true,
      threads,
    });
  
  },
);


threadsRouter.post("/", async (req: Request, res: Response) => {
  const userId = Number(res.locals.user!.id);

  if (!Number.isInteger(userId) || userId <= 0) {
    throw new HttpError(401, "You must be logged in.")
  } 

  const profile = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();

    if (!profile) {
      throw new HttpError(409, "Finish Profile")
    }

    const { title, category, body } = req.body;


  if (
    typeof title !== "string" || !title.trim() || title.trim().length > 100 ||
    typeof category !== "string" || !category.trim() ||
    typeof body !== "string" || !body.trim()
  
  ) { throw new HttpError (400, "Complete all required fields");}
  const thread = await db
    .insertInto("threads")
    .values({
      profile_id: profile.id,
      title: title.trim(),
      category: category.trim(),
      body: body.trim(),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
    
  res.status(201).json({
    success: true,
    thread,
  });
});

threadsRouter.post("/:id/replies", async (req: Request, res: Response) => {
  const userId = Number(res.locals.user!.id);

  if (!Number.isInteger(userId) || userId <=0) {
    throw new HttpError(401, "Must be logged in");
  }
  const threadId = Number(req.params.id);
  if (!Number.isInteger(threadId) || threadId <= 0) {
    throw new HttpError(400, "Invalid ID");
  }

  const profile = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();

    if (!profile) {
      throw new HttpError(409, "Finish your profile first.");
    }

    const thread = await db
      .selectFrom("threads")
      .select("id")
      .where("id", "=", threadId)
      .executeTakeFirst();

      if (!thread) {
        throw new HttpError(404, "No thread found");
      }

      const { body } = req.body;
      if (typeof body !== "string" || !body.trim()) {
        throw new HttpError(404, "Reply can'b be empty")
      }

      const reply = await db
        .insertInto("threads_reply")
        .values({
          thread_id: threadId,
          profile_id: profile.id,
          body: body.trim(),
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      res.status(201).json({
        success: true,
        reply,
      });
});

threadsRouter.get("/:id", async (req: Request, res: Response) => {
  const threadId = Number(req.params.id);

  if (!Number.isInteger(threadId) || threadId <= 0) {
    throw new HttpError(400, "Invalid ID");
  }
  const thread = await db
    .selectFrom("threads")
    .selectAll()
    .where("id", "=", threadId)
    .executeTakeFirst();

    if (!thread) {
      throw new HttpError(404, "Thread not found");
    }

    const replies = await db
      .selectFrom("threads_reply")
      .selectAll()
      .where("thread_id", "=", threadId)
      .execute();

    res.status(200).json({
      success: true,
      thread,
      replies,
    });

});

threadsRouter.delete("/:id/replies/:replyId", async (req: Request, res: Response) => {
  const userId = Number(res.locals.user!.id);

  if (!Number.isInteger(userId) || userId <= 0) {
    throw new HttpError(401, "Must log in")
  }
  const threadId = Number(req.params.id);
  const replyId = Number(req.params.replyId);

  if (!Number.isInteger(threadId) || threadId <= 0 ||
      !Number.isInteger(replyId) || replyId <= 0) {
        throw new HttpError (400, "Invalid ID");

      }
      const profile = await db
        .selectFrom("profiles")
        .select("id")
        .where("user_id", "=", userId)
        .executeTakeFirst();

      if (!profile) {
        throw new HttpError(409, "Finish profile first");
      }

      const deletedReply = await db
        .deleteFrom("threads_reply")
        .where("id", "=", replyId)
        .where("thread_id", "=", threadId)
        .where("profile_id", "=", profile.id)
        .returning("id")
        .executeTakeFirst();

      if (!deletedReply) {
        throw new HttpError(404, "No reply or not your reply")
      }

      res.status(200).json({
        success:true,
        message: "Reply deleted successfully."
      });
});

threadsRouter.delete("/:id", async (req: Request, res: Response) =>{
  const userId = Number(res.locals.user!.id);

  if (!Number.isInteger(userId) || userId <= 0) {
    throw new HttpError(401, "Must log in")
  }
  const threadId = Number(req.params.id);

  if (!Number.isInteger(threadId) || threadId <= 0) {
    throw new HttpError(400, "Invalid ID");
  }
  const profile = await db
    .selectFrom("profiles")
    .select("id")
    .where("user_id", "=", userId)
    .executeTakeFirst();

  if (!profile) {
    throw new HttpError(409, "Finish profile first");
  }

  await db.transaction().execute(async (trx) => {

    const thread = await trx
      .selectFrom("threads")
      .select("id")
      .where("id", "=", threadId)
      .where("profile_id", "=", profile.id)
      .executeTakeFirst();

      if (!thread) {
        throw new HttpError(404, "No thread");
      }

   

        await trx
          .deleteFrom("threads")
          .where("id", "=", threadId)
          .where("profile_id", "=", profile.id)
          .execute();

    });

    res.status(200).json({
      success: true,
      message: "Thread deleted successfully."
    });
  });


  return threadsRouter;

}
