import GalleryAlbum from "../models/GalleryAlbum.js";
import { ApiError, success } from "../utils/apiResponse.js";
import { deleteFileByUrl, deleteFilesByUrls } from "../utils/r2DeleteHelper.js";
import { logActivity } from "../utils/activityLogger.js";
import { uploadToR2 } from "../config/r2.js";
import { v4 as uuidv4 } from "uuid";

/**
 * Resolve a 4-digit year from explicit year value, album date string, or fallback timestamp.
 */
function resolveAlbumYear(yearValue, dateStr, fallbackDate) {
  const parsedExplicit = parseInt(yearValue, 10);
  if (Number.isInteger(parsedExplicit) && parsedExplicit >= 1900 && parsedExplicit <= 2100) {
    return parsedExplicit;
  }

  if (typeof dateStr === "string") {
    const match = dateStr.match(/\b(19|20)\d{2}\b/);
    if (match) {
      return parseInt(match[0], 10);
    }
  }

  if (fallbackDate) {
    return new Date(fallbackDate).getFullYear();
  }

  return new Date().getFullYear();
}

function serializeAlbum(albumDoc) {
  const obj = albumDoc.toObject ? albumDoc.toObject() : { ...albumDoc };
  obj.year = resolveAlbumYear(obj.year, obj.date, obj.createdAt);
  obj.images = Array.isArray(obj.images) ? obj.images : [];
  obj.videos = Array.isArray(obj.videos) ? obj.videos : [];
  return obj;
}

export const listAlbums = async (req, res, next) => {
  try {
    const albums = await GalleryAlbum.find().sort({ createdAt: -1 });
    const serialized = albums.map(serializeAlbum).sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    return success(res, 200, serialized, "Gallery albums retrieved successfully");
  } catch (error) {
    next(error);
  }
};

export const getAlbumById = async (req, res, next) => {
  try {
    const album = await GalleryAlbum.findById(req.params.id);
    if (!album) {
      throw new ApiError(404, "Album not found");
    }
    return success(res, 200, serializeAlbum(album), "Album retrieved successfully");
  } catch (error) {
    next(error);
  }
};

export const createAlbum = async (req, res, next) => {
  try {
    const payload = {
      ...req.body,
      year: resolveAlbumYear(req.body.year, req.body.date),
    };
    const album = new GalleryAlbum(payload);
    await album.save();
    await logActivity(req, "CREATE_GALLERY_ALBUM", {
      albumId: album._id,
      title: album.title,
      year: album.year,
    });
    return success(res, 201, serializeAlbum(album), "Album created successfully");
  } catch (error) {
    next(error);
  }
};

export const updateAlbum = async (req, res, next) => {
  try {
    const album = await GalleryAlbum.findById(req.params.id);
    if (!album) {
      throw new ApiError(404, "Album not found");
    }

    // Delete old cover image if replaced and not still referenced in album images
    if (
      req.body.coverImage &&
      req.body.coverImage !== album.coverImage &&
      !(album.images || []).includes(album.coverImage)
    ) {
      await deleteFileByUrl(album.coverImage);
    }

    const { title, description, coverImage, date, year } = req.body;
    if (title !== undefined) album.title = title;
    if (description !== undefined) album.description = description;
    if (coverImage !== undefined) album.coverImage = coverImage;
    if (date !== undefined) album.date = date;

    if (year !== undefined || date !== undefined) {
      album.year = resolveAlbumYear(
        year !== undefined ? year : album.year,
        album.date,
        album.createdAt
      );
    }

    await album.save();
    await logActivity(req, "UPDATE_GALLERY_ALBUM", {
      albumId: album._id,
      title: album.title,
      year: album.year,
    });
    return success(res, 200, serializeAlbum(album), "Album updated successfully");
  } catch (error) {
    next(error);
  }
};

export const removeAlbum = async (req, res, next) => {
  try {
    const album = await GalleryAlbum.findById(req.params.id);
    if (!album) {
      throw new ApiError(404, "Album not found");
    }

    // Delete cover image from R2
    if (album.coverImage) {
      await deleteFileByUrl(album.coverImage);
    }

    // Delete all images in the album from R2
    if (album.images && album.images.length > 0) {
      await deleteFilesByUrls(album.images);
    }

    // Delete all videos (and optional thumbnails) in the album from R2
    if (album.videos && album.videos.length > 0) {
      const videoUrls = album.videos
        .flatMap((v) => [v.url, v.thumbnail])
        .filter(Boolean);
      if (videoUrls.length > 0) {
        await deleteFilesByUrls(videoUrls);
      }
    }

    await album.deleteOne();
    await logActivity(req, "DELETE_GALLERY_ALBUM", {
      albumId: album._id,
      title: album.title,
    });
    return success(res, 200, null, "Album deleted successfully");
  } catch (error) {
    next(error);
  }
};

export const uploadGalleryMedia = async (req, res, next) => {
  try {
    if (!req.file) {
      throw new ApiError(400, "Please upload an image or video file");
    }

    const originalExt = req.file.originalname.includes(".")
      ? req.file.originalname.split(".").pop()
      : "bin";
    const isVideo = req.file.mimetype.startsWith("video/");
    const folder = isVideo ? "uploads/videos" : "uploads";
    const uniqueKey = `${folder}/${uuidv4()}.${originalExt}`;

    const mediaUrl = await uploadToR2(req.file.buffer, req.file.mimetype, uniqueKey);

    return success(
      res,
      200,
      {
        url: mediaUrl,
        mediaType: isVideo ? "video" : "image",
        mimeType: req.file.mimetype,
      },
      `${isVideo ? "Video" : "Image"} uploaded successfully`
    );
  } catch (error) {
    next(error);
  }
};

export const addImage = async (req, res, next) => {
  try {
    const { imageUrl } = req.body;
    if (!imageUrl) {
      throw new ApiError(400, "Please provide imageUrl");
    }

    const album = await GalleryAlbum.findById(req.params.id);
    if (!album) {
      throw new ApiError(404, "Album not found");
    }

    album.images.push(imageUrl);
    await album.save();
    await logActivity(req, "ADD_GALLERY_IMAGE", {
      albumId: album._id,
      title: album.title,
      imageUrl,
    });
    return success(res, 200, serializeAlbum(album), "Image added to album successfully");
  } catch (error) {
    next(error);
  }
};

export const removeImage = async (req, res, next) => {
  try {
    const imageUrl = req.query.url || req.body.url;
    const albumId = req.query.albumId || req.body.albumId;
    if (!imageUrl) {
      throw new ApiError(400, "Please provide the image URL to delete");
    }

    const album = albumId
      ? await GalleryAlbum.findById(albumId)
      : await GalleryAlbum.findOne({ images: imageUrl });
    if (!album) {
      throw new ApiError(404, "Image not found in any album");
    }

    // Delete the file from R2 only if it's not also used as the album cover
    if (album.coverImage !== imageUrl) {
      await deleteFileByUrl(imageUrl);
    }

    album.images = album.images.filter((img) => img !== imageUrl);
    await album.save();
    await logActivity(req, "DELETE_GALLERY_IMAGE", {
      albumId: album._id,
      title: album.title,
      imageUrl,
    });
    return success(res, 200, serializeAlbum(album), "Image removed from album successfully");
  } catch (error) {
    next(error);
  }
};

export const addVideo = async (req, res, next) => {
  try {
    const { url, title = "", thumbnail = "" } = req.body;
    if (!url || typeof url !== "string" || !url.trim()) {
      throw new ApiError(400, "Please provide a valid video URL");
    }

    const album = await GalleryAlbum.findById(req.params.id);
    if (!album) {
      throw new ApiError(404, "Album not found");
    }

    album.videos.push({
      url: url.trim(),
      title: title.trim(),
      thumbnail: thumbnail.trim(),
    });
    await album.save();
    await logActivity(req, "ADD_GALLERY_VIDEO", {
      albumId: album._id,
      title: album.title,
      videoUrl: url.trim(),
    });
    return success(res, 200, serializeAlbum(album), "Video added to album successfully");
  } catch (error) {
    next(error);
  }
};

export const removeVideo = async (req, res, next) => {
  try {
    const { id, videoId } = req.params;
    const videoUrl = req.query.url || req.body?.url;

    const album = await GalleryAlbum.findById(id);
    if (!album) {
      throw new ApiError(404, "Album not found");
    }

    const targetVideo = album.videos.find(
      (v) => (videoId && v._id.toString() === videoId) || (videoUrl && v.url === videoUrl)
    );
    if (!targetVideo) {
      throw new ApiError(404, "Video not found in album");
    }

    await deleteFileByUrl(targetVideo.url);
    if (targetVideo.thumbnail) {
      await deleteFileByUrl(targetVideo.thumbnail);
    }

    album.videos = album.videos.filter(
      (v) => v._id.toString() !== targetVideo._id.toString()
    );
    await album.save();
    await logActivity(req, "DELETE_GALLERY_VIDEO", {
      albumId: album._id,
      title: album.title,
      videoUrl: targetVideo.url,
    });
    return success(res, 200, serializeAlbum(album), "Video removed from album successfully");
  } catch (error) {
    next(error);
  }
};
