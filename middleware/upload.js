import multer from "multer";
import { ApiError } from "../utils/apiResponse.js";
import "dotenv/config";
import { env } from "../config/env.js"

const storage = multer.memoryStorage();
const fileSize = env.FILE_UPLOAD_SIZE;

export const upload = multer({
  storage,
  limits: {
    fileSize: fileSize * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new ApiError(400, "Only image files are allowed!"), false);
    }
  },
});
