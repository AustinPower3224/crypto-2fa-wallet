import "dotenv/config";
import fs from "fs";
import path from "path";
import { db } from "./client";

const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
db.exec(schema);

console.log(`Database initialized at ${process.env.DB_PATH || "./data/wallet.db"}`);
