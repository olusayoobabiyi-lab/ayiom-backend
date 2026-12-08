import BibleVersion from "../models/BibleVersion.js";
import BibleActivity from "../models/BibleActivity.js";
import { ApiError, success } from "../utils/apiResponse.js";
import { logActivity } from "../utils/activityLogger.js";

const HELLOAO_BASE = "https://bible.helloao.org/api";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_CHAPTER_CACHE = 300;

const DEFAULT_VERSIONS = [
  {
    translationId: "eng_kjv",
    shortName: "KJV",
    name: "King James Version",
    language: "English",
    isActive: true,
    isDefault: true,
    sortOrder: 1,
  },
  {
    translationId: "BSB",
    shortName: "BSB",
    name: "Berean Standard Bible",
    language: "English",
    isActive: true,
    isDefault: false,
    sortOrder: 2,
  },
  {
    translationId: "ENGWEBP",
    shortName: "WEB",
    name: "World English Bible",
    language: "English",
    isActive: true,
    isDefault: false,
    sortOrder: 3,
  },
];

let seedPromise = null;
const apiCache = new Map();

async function ensureDefaultVersions() {
  const count = await BibleVersion.countDocuments();
  if (count > 0) return;

  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const recheck = await BibleVersion.countDocuments();
        if (recheck === 0) {
          await BibleVersion.insertMany(DEFAULT_VERSIONS);
        }
      } finally {
        seedPromise = null;
      }
    })();
  }
  await seedPromise;
}

function getCached(key) {
  const entry = apiCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    apiCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key, data) {
  if (apiCache.size >= MAX_CHAPTER_CACHE) {
    const oldestKey = apiCache.keys().next().value;
    if (oldestKey) apiCache.delete(oldestKey);
  }
  apiCache.set(key, { data, timestamp: Date.now() });
}

async function fetchHelloAo(endpointPath) {
  const cached = getCached(endpointPath);
  if (cached) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(`${HELLOAO_BASE}${endpointPath}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new ApiError(
        response.status === 404 ? 404 : 502,
        response.status === 404
          ? "Requested Bible resource was not found on Bible API"
          : `Bible API returned status ${response.status}`
      );
    }

    const data = await response.json();
    setCached(endpointPath, data);
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === "AbortError") {
      throw new ApiError(504, "Bible API request timed out");
    }
    throw new ApiError(502, "Unable to reach Bible API service");
  } finally {
    clearTimeout(timeout);
  }
}

async function recordBibleActivity(req, payload) {
  try {
    const ipAddress = req.ip || req.headers["x-forwarded-for"] || req.socket?.remoteAddress;
    const userAgent = req.headers["user-agent"];

    await BibleActivity.create({
      ...payload,
      ipAddress,
      userAgent,
    });
  } catch (err) {
    console.error("Failed to record Bible activity:", err.message);
  }
}

/* ========================= PUBLIC ENDPOINTS ========================= */

export const listActiveVersions = async (_req, res, next) => {
  try {
    await ensureDefaultVersions();
    const versions = await BibleVersion.find({ isActive: true }).sort({
      sortOrder: 1,
      name: 1,
    });
    return success(res, 200, versions, "Available Bible versions retrieved successfully");
  } catch (error) {
    next(error);
  }
};

export const getBooks = async (req, res, next) => {
  try {
    await ensureDefaultVersions();
    const { translationId } = req.params;

    const version = await BibleVersion.findOne({ translationId, isActive: true });
    if (!version) {
      throw new ApiError(404, "Bible version is not available or disabled");
    }

    const data = await fetchHelloAo(`/${encodeURIComponent(translationId)}/books.json`);

    return success(
      res,
      200,
      {
        version,
        translation: data.translation,
        books: data.books || [],
      },
      "Bible books retrieved successfully"
    );
  } catch (error) {
    next(error);
  }
};

export const getChapter = async (req, res, next) => {
  try {
    await ensureDefaultVersions();
    const { translationId, bookId, chapter } = req.params;
    const chapterNum = parseInt(chapter, 10);
    const verseNum = req.query.verse ? parseInt(req.query.verse, 10) : undefined;

    if (!Number.isInteger(chapterNum) || chapterNum < 1) {
      throw new ApiError(400, "Invalid chapter number");
    }

    const version = await BibleVersion.findOne({ translationId, isActive: true });
    if (!version) {
      throw new ApiError(404, "Bible version is not available or disabled");
    }

    const safeBook = encodeURIComponent(bookId.toUpperCase());
    const data = await fetchHelloAo(
      `/${encodeURIComponent(translationId)}/${safeBook}/${chapterNum}.json`
    );

    // Log anonymous reading activity
    recordBibleActivity(req, {
      action: "READ_CHAPTER",
      translationId: version.translationId,
      translationShortName: version.shortName,
      translationName: version.name,
      bookId: data.book?.id || bookId.toUpperCase(),
      bookName: data.book?.commonName || data.book?.name || bookId,
      chapter: chapterNum,
      ...(Number.isInteger(verseNum) && verseNum > 0 ? { verse: verseNum } : {}),
    });

    return success(res, 200, data, "Bible chapter retrieved successfully");
  } catch (error) {
    next(error);
  }
};

export const logVerseSelection = async (req, res, next) => {
  try {
    const { translationId, bookId, bookName, chapter, verse } = req.body || {};
    const chapterNum = parseInt(chapter, 10);
    const verseNum = parseInt(verse, 10);

    if (!translationId || !bookId || !Number.isInteger(chapterNum) || !Number.isInteger(verseNum)) {
      throw new ApiError(400, "translationId, bookId, chapter, and verse are required");
    }

    const version = await BibleVersion.findOne({ translationId, isActive: true });
    if (!version) {
      throw new ApiError(404, "Bible version not found");
    }

    await recordBibleActivity(req, {
      action: "SELECT_VERSE",
      translationId: version.translationId,
      translationShortName: version.shortName,
      translationName: version.name,
      bookId: bookId.toUpperCase(),
      bookName: bookName || bookId,
      chapter: chapterNum,
      verse: verseNum,
    });

    return success(res, 201, null, "Bible reading activity recorded");
  } catch (error) {
    next(error);
  }
};

/* ========================= ADMIN ENDPOINTS ========================= */

export const adminListVersions = async (_req, res, next) => {
  try {
    await ensureDefaultVersions();
    const versions = await BibleVersion.find().sort({ sortOrder: 1, name: 1 });
    return success(res, 200, versions, "All Bible versions retrieved successfully");
  } catch (error) {
    next(error);
  }
};

export const adminGetCatalog = async (req, res, next) => {
  try {
    const data = await fetchHelloAo("/available_translations.json");
    const allTranslations = data.translations || data || [];
    const search = (req.query.search || "").trim().toLowerCase();
    const language = (req.query.language || "").trim().toLowerCase();

    let filtered = allTranslations;
    if (language && language !== "all") {
      filtered = filtered.filter(
        (t) =>
          (t.language || "").toLowerCase() === language ||
          (t.languageEnglishName || "").toLowerCase().includes(language) ||
          (t.languageName || "").toLowerCase().includes(language)
      );
    }

    if (search) {
      filtered = filtered.filter(
        (t) =>
          (t.id || "").toLowerCase().includes(search) ||
          (t.shortName || "").toLowerCase().includes(search) ||
          (t.name || "").toLowerCase().includes(search) ||
          (t.englishName || "").toLowerCase().includes(search)
      );
    }

    const compact = filtered.slice(0, 150).map((t) => ({
      id: t.id,
      shortName: t.shortName || t.id,
      name: t.englishName || t.name || t.id,
      nativeName: t.name,
      language: t.languageEnglishName || t.languageName || t.language || "Unknown",
      languageCode: t.language || "",
      numberOfBooks: t.numberOfBooks,
    }));

    return success(
      res,
      200,
      {
        totalMatched: filtered.length,
        translations: compact,
      },
      "Bible API catalog retrieved successfully"
    );
  } catch (error) {
    next(error);
  }
};

export const adminAddVersion = async (req, res, next) => {
  try {
    await ensureDefaultVersions();
    const {
      translationId,
      shortName,
      name,
      language = "English",
      isActive = true,
      isDefault = false,
      sortOrder,
    } = req.body;

    if (!translationId || !shortName || !name) {
      throw new ApiError(400, "translationId, shortName, and name are required");
    }

    const existing = await BibleVersion.findOne({ translationId: translationId.trim() });
    if (existing) {
      throw new ApiError(409, `Bible version '${translationId}' is already configured`);
    }

    // Verify translation exists on helloao.org before saving
    await fetchHelloAo(`/${encodeURIComponent(translationId.trim())}/books.json`);

    if (isDefault) {
      await BibleVersion.updateMany({}, { isDefault: false });
    }

    const count = await BibleVersion.countDocuments();
    const version = await BibleVersion.create({
      translationId: translationId.trim(),
      shortName: shortName.trim(),
      name: name.trim(),
      language: language.trim(),
      isActive: Boolean(isActive),
      isDefault: Boolean(isDefault),
      sortOrder: Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : count + 1,
    });

    await logActivity(req, "CREATE_BIBLE_VERSION", {
      versionId: version._id,
      translationId: version.translationId,
      shortName: version.shortName,
      name: version.name,
    });

    return success(res, 201, version, "Bible version added successfully");
  } catch (error) {
    next(error);
  }
};

export const adminUpdateVersion = async (req, res, next) => {
  try {
    const version = await BibleVersion.findById(req.params.id);
    if (!version) {
      throw new ApiError(404, "Bible version not found");
    }

    const { shortName, name, language, isActive, isDefault, sortOrder } = req.body;

    // Prevent disabling the last active version
    if (isActive === false && version.isActive) {
      const otherActiveCount = await BibleVersion.countDocuments({
        _id: { $ne: version._id },
        isActive: true,
      });
      if (otherActiveCount === 0) {
        throw new ApiError(400, "At least one Bible version must remain active");
      }
    }

    if (isDefault === true) {
      await BibleVersion.updateMany({ _id: { $ne: version._id } }, { isDefault: false });
      version.isDefault = true;
      version.isActive = true; // Default version should always be active
    } else if (isDefault === false) {
      version.isDefault = false;
    }

    if (shortName !== undefined) version.shortName = shortName.trim();
    if (name !== undefined) version.name = name.trim();
    if (language !== undefined) version.language = language.trim();
    if (isActive !== undefined && isDefault !== true) version.isActive = Boolean(isActive);
    if (sortOrder !== undefined && Number.isFinite(Number(sortOrder))) {
      version.sortOrder = Number(sortOrder);
    }

    await version.save();

    await logActivity(req, "UPDATE_BIBLE_VERSION", {
      versionId: version._id,
      translationId: version.translationId,
      shortName: version.shortName,
      isActive: version.isActive,
      isDefault: version.isDefault,
    });

    return success(res, 200, version, "Bible version updated successfully");
  } catch (error) {
    next(error);
  }
};

export const adminDeleteVersion = async (req, res, next) => {
  try {
    const version = await BibleVersion.findById(req.params.id);
    if (!version) {
      throw new ApiError(404, "Bible version not found");
    }

    const totalCount = await BibleVersion.countDocuments();
    if (totalCount <= 1) {
      throw new ApiError(400, "Cannot delete the last remaining Bible version");
    }

    const wasDefault = version.isDefault;
    await version.deleteOne();

    if (wasDefault) {
      const nextDefault = await BibleVersion.findOne({ isActive: true }).sort({ sortOrder: 1 });
      if (nextDefault) {
        nextDefault.isDefault = true;
        await nextDefault.save();
      }
    }

    await logActivity(req, "DELETE_BIBLE_VERSION", {
      versionId: version._id,
      translationId: version.translationId,
      shortName: version.shortName,
    });

    return success(res, 200, null, "Bible version removed successfully");
  } catch (error) {
    next(error);
  }
};

export const adminListActivity = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;

    const query = {};
    if (req.query.translationId) {
      query.translationId = req.query.translationId;
    }
    if (req.query.search) {
      const regex = new RegExp(req.query.search, "i");
      query.$or = [
        { bookName: regex },
        { bookId: regex },
        { translationShortName: regex },
        { translationName: regex },
        { action: regex },
      ];
    }

    const [logs, total, topVersions, topBooks] = await Promise.all([
      BibleActivity.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      BibleActivity.countDocuments(query),
      BibleActivity.aggregate([
        { $group: { _id: "$translationShortName", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),
      BibleActivity.aggregate([
        { $group: { _id: "$bookName", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),
    ]);

    return success(
      res,
      200,
      {
        logs,
        summary: {
          totalActivities: await BibleActivity.countDocuments(),
          topVersions: topVersions.map((v) => ({ name: v._id || "Unknown", count: v.count })),
          topBooks: topBooks.map((b) => ({ name: b._id || "Unknown", count: b.count })),
        },
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit) || 1,
        },
      },
      "Bible reading activity retrieved successfully"
    );
  } catch (error) {
    next(error);
  }
};
