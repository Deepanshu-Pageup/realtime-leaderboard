import express from "express";
import { errorMiddleWare } from "./middlewares/error.middleware.js";
import { notFoundMiddleware } from "./middlewares/not-found.middleware.js";
import router from "./routes/index.js";

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/", router);
app.use(notFoundMiddleware);
app.use(errorMiddleWare);

export default app;
