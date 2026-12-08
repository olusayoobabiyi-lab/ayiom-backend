import { Router } from "express";
import asyncHandler from "../middleware/asyncHandler.js";
import * as bibleController from "../controllers/bibleController.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/role.js";

const router = Router();

// Admin Bible Version Configuration & Activity Monitoring
router.get(
  "/admin/versions",
  authenticate,
  requireRole("admin", "system_admin"),
  asyncHandler(bibleController.adminListVersions)
);
router.get(
  "/admin/catalog",
  authenticate,
  requireRole("admin", "system_admin"),
  asyncHandler(bibleController.adminGetCatalog)
);
router.post(
  "/admin/versions",
  authenticate,
  requireRole("admin", "system_admin"),
  asyncHandler(bibleController.adminAddVersion)
);
router.put(
  "/admin/versions/:id",
  authenticate,
  requireRole("admin", "system_admin"),
  asyncHandler(bibleController.adminUpdateVersion)
);
router.delete(
  "/admin/versions/:id",
  authenticate,
  requireRole("admin", "system_admin"),
  asyncHandler(bibleController.adminDeleteVersion)
);
router.get(
  "/admin/activity",
  authenticate,
  requireRole("admin", "system_admin"),
  asyncHandler(bibleController.adminListActivity)
);

// Public Bible Reader Routes (Proxied through backend for activity tracking)
router.get("/versions", asyncHandler(bibleController.listActiveVersions));
router.post("/activity", asyncHandler(bibleController.logVerseSelection));
router.get("/:translationId/books", asyncHandler(bibleController.getBooks));
router.get(
  "/:translationId/books/:bookId/chapters/:chapter",
  asyncHandler(bibleController.getChapter)
);

export default router;
