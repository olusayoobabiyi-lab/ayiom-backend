import mongoose from "mongoose";

const BibleVersionSchema = new mongoose.Schema(
  {
    translationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    shortName: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    language: {
      type: String,
      default: "English",
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const BibleVersion = mongoose.model("BibleVersion", BibleVersionSchema);

export default BibleVersion;
