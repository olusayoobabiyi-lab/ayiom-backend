import mongoose from "mongoose";

const GalleryVideoSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: true,
      trim: true,
    },
    title: {
      type: String,
      default: "",
      trim: true,
    },
    thumbnail: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { _id: true }
);

const GalleryAlbumSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
    },
    coverImage: {
      type: String,
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    year: {
      type: Number,
      index: true,
    },
    images: {
      type: [String],
      default: [],
    },
    videos: {
      type: [GalleryVideoSchema],
      default: [],
    },
  },
  { timestamps: true }
);

const GalleryAlbum = mongoose.model("GalleryAlbum", GalleryAlbumSchema);

export default GalleryAlbum;
