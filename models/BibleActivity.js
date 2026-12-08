import mongoose from "mongoose";

const BibleActivitySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    translationId: {
      type: String,
      trim: true,
      index: true,
    },
    translationShortName: {
      type: String,
      trim: true,
    },
    translationName: {
      type: String,
      trim: true,
    },
    bookId: {
      type: String,
      trim: true,
      index: true,
    },
    bookName: {
      type: String,
      trim: true,
    },
    chapter: {
      type: Number,
    },
    verse: {
      type: Number,
    },
    ipAddress: {
      type: String,
    },
    userAgent: {
      type: String,
    },
  },
  { timestamps: true }
);

const BibleActivity = mongoose.model("BibleActivity", BibleActivitySchema);

export default BibleActivity;
