import { Router } from "express";
import { homeRouter } from "../features/site/home-routes.js";
import { authRouter } from "../features/auth/routes.js";
import { profilesRouter } from "../features/profile/routes.js";
import { companionsRouter } from "../features/profile/companions/routes.js";
import { finderRouter } from "../features/finder/routes.js";
import { threadsRouter } from "../features/threads/routes.js";
import { friendsRouter } from "../features/friends/routes.js";
import { messagesRouter } from "../features/messages/routes.js";
import { usersRouter } from "../features/profile/user-routes.js";
import { discoverRouter } from "../features/discover/routes.js";
import { accountRouter } from "../features/account/routes.js";
import { legalRouter } from "../features/site/legal-routes.js";

/**
 * Mount the routers defined alongside their pages in src/features.
 */
export const routes = Router();

routes.use("/", homeRouter); // /, /health
routes.use("/", authRouter); // /login, /signup, /logout
routes.use("/", legalRouter); // /guidelines, /privacy, /terms, /robots.txt
routes.use("/account", accountRouter); // password, devices, delete account
routes.use("/profile", profilesRouter);
routes.use("/profile", companionsRouter); // /companions, /study, /gaming, /dating
routes.use("/users", usersRouter);
routes.use("/finder", finderRouter);
routes.use("/threads", threadsRouter);
routes.use("/friends", friendsRouter);
routes.use("/messages", messagesRouter); // private messages between friends
routes.use("/discover", discoverRouter);
