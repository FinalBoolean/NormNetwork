import { Router } from "express";
import { homeRouter } from "./home.js";
import { authRouter } from "./auth.js";
import { profilesRouter } from "./profiles.js";
import { companionsRouter } from "./companions.js";
import { finderRouter } from "./finder.js";
import { threadsRouter } from "./threads.js";
import { friendsRouter } from "./friends.js";
import { usersRouter } from "./users.js";
import { discoverRouter } from "./discover.js";
import { accountRouter } from "./account.js";
import { legalRouter } from "./legal.js";

/**
 * Each feature has its own router file. To add a page, add a route to the
 * matching file. For a new feature, create a router and mount it here.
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
routes.use("/discover", discoverRouter);
