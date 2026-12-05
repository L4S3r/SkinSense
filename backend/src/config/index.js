import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env file from backend directory
dotenv.config({ path: path.join(__dirname, "../../.env") });

export const PORT = process.env.PORT || 5000;
export const YOUCAM_API_KEY = process.env.YOUCAM_API_KEY && process.env.YOUCAM_API_KEY.trim();
export const MOCK_MODE = process.env.MOCK === "true";
export const MAX_REAL_ANALYSES = Math.max(1, parseInt(process.env.MAX_REAL_ANALYSES || "4", 10) || 4);

if (!YOUCAM_API_KEY && !MOCK_MODE) {
  console.warn(
    "\n⚠️  No YouCam API key found.\n" +
    "   Copy .env.example to .env and set YOUCAM_API_KEY (or set MOCK=true), then restart.\n"
  );
}
