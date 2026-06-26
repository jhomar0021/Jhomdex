/**
 * ANI-METRIC Client Engine - Multi-Page Server Filter & Auto-Carousel Synchronizer
 */

const KITSU_BASE = "https://kitsu.io/api/edge";
let currentSlideIndex = 0;
let slideCount = 0;
let currentActiveViewType = "";
let selectedActiveGenre = "all";
let selectedReleasesGenre = "all";
let heroLoopInterval = null;
let nextReleasesPageUrl = null;
let bgCycleInterval = null; // Holds the reference to our background reloader

if (!window.backgroundDataCache) {
  window.backgroundDataCache = { anime: [], manga: [], manhwa: [] };
  window.hasDashboardLoaded = false;
}

const MASTER_GENRES_REGISTRY = [
  "all",
  "action",
  "comedy",
  "drama",
  "fantasy",
  "romance",
  "sci-fi",
  "adventure",
  "mystery",
  "thriller",
  "slice of life",
  "supernatural",
];

$(document).ready(function () {
  $(window).on("hashchange", router).trigger("hashchange");

  $(document).on("click", "#next-slide", () => {
    moveSlide(1);
    restartHeroTimer();
  });
  $(document).on("click", "#prev-slide", () => {
    moveSlide(-1);
    restartHeroTimer();
  });

  $(document).on("click", ".indicator-dot", function () {
    const targetIndex = parseInt($(this).attr("data-target-slide"));
    jumpToSlide(targetIndex);
    restartHeroTimer();
  });

  $("#hero-carousel").hover(
    () => clearInterval(heroLoopInterval),
    () => startHeroTimer(),
  );

  $("#genre-selector").on("change", executeServerSideGenreFilter);
  $("#releases-genre-filter").on("change", executeServerSideReleasesFilter);
  $("#load-more-releases").on("click", appendNextReleasesBatch);
});

/**
 * SPA State Router Controller
 */
async function router() {
  const hash = window.location.hash || "#home";
  const [view, queryString] = hash.split("?");
  const params = new URLSearchParams(queryString);

  $(".app-view").addClass("hidden");

  // Restore default document background settings when navigating home/list spaces
  // Add this at the top of your app.js
  const backgroundQueue = [
    "url('https://media4.giphy.com/media/v1.Y2lkPTc5MGI3NjExeDFkOXdwYmRyODA0YTI3Y2EwOTlueDV5MjQ0dnBnZG41bnpnbGMyMCZlcD12MV9naWZzX3JlbGF0ZWQmY3Q9Zw/l3c4VbE2i6fvtJvEnU/200.webp')",
    "url('https://media2.giphy.com/media/v1.Y2lkPTc5MGI3NjExeDFkOXdwYmRyODA0YTI3Y2EwOTlueDV5MjQ0dnBnZG41bnpnbGMyMCZlcD12MV9naWZzX3JlbGF0ZWQmY3Q9Zw/CkzASXWphfkQ5CF6ny/200.webp')",
  ];
  let currentBgIndex = 0;
  let bgCycleInterval = null;

  // Inside your router function:
  if (view !== "#title-deck") {
    clearInterval(bgCycleInterval);

    const applyBackground = (index) => {
      const overlay =
        "linear-gradient(rgba(241, 29, 82, 0.76), rgba(214, 10, 221, 0.68))";
      $("body").css({
        background: `${overlay}, ${backgroundQueue[index]} no-repeat center center fixed`,
        "background-size": "cover",
        transition: "background 0.8s ease-in-out", // Adds a nice cross-fade effect
      });
    };

    // Initialize first background
    applyBackground(currentBgIndex);

    // Cycle every 4 seconds
    bgCycleInterval = setInterval(() => {
      currentBgIndex = (currentBgIndex + 1) % backgroundQueue.length;
      applyBackground(currentBgIndex);
    }, 4000);

    $("nav, footer").removeClass("hidden");
  } else {
    clearInterval(bgCycleInterval);
  }

  // After your main news data fetches:
  function updateBackgroundQueue(newsItems) {
    backgroundQueue = newsItems.map((item) => `url('${item.imageUrl}')`);
  }

  clearInterval(heroLoopInterval);

  if (view === "#home" || view === "") {
    $("#view-home").removeClass("hidden");
    await initializeCoreDashboard();
  } else if (view === "#full-list") {
    $("#view-full-list").removeClass("hidden");
    currentActiveViewType = params.get("type");
    displayCachedArchiveList(currentActiveViewType);
  } else if (view === "#title-deck") {
    // Isolated Single Tab Presentation View
    $("#view-title-deck").removeClass("hidden");
    $("nav, footer").addClass("hidden"); // Strip nav/footer wrapper elements out for clean standalone focus
    loadIsolatedTitleDeck(params.get("id"), params.get("type"));
  }
}

function showSectionSkeleton(targetGridId, count = 6, appendMode = false) {
  const target = $(targetGridId);
  if (!appendMode) target.empty();

  for (let i = 0; i < count; i++) {
    target.append(`
            <div class="animate-pulse border-2 border-gray-800 bg-[#0b0d19]/60 p-3 h-72 flex flex-col gap-3 rounded-sm skeleton-temp-node">
                <div class="w-full h-44 bg-gray-900 skeleton-pulse"></div>
                <div class="h-3 bg-gray-800 rounded w-5/6 skeleton-pulse"></div>
            </div>
        `);
  }
}

async function initializeCoreDashboard() {
  const relFilter = $("#releases-genre-filter").empty();
  MASTER_GENRES_REGISTRY.forEach((g) => {
    const isSelected = g === selectedReleasesGenre ? "selected" : "";
    relFilter.append(
      `<option value="${g}" ${isSelected} class="bg-[#111424]">${g.toUpperCase()}</option>`,
    );
  });

  if (window.hasDashboardLoaded) {
    renderCards(
      window.backgroundDataCache.anime.slice(0, 6),
      "#top-anime-grid",
      "anime",
    );
    renderCards(
      window.backgroundDataCache.manga.slice(0, 6),
      "#top-manga-grid",
      "manga",
    );
    renderCards(
      window.backgroundDataCache.manhwa.slice(0, 6),
      "#top-manhwa-grid",
      "manhwa",
    );
    startHeroTimer();
    return;
  }

  showSectionSkeleton("#top-anime-grid");
  showSectionSkeleton("#top-manga-grid");
  showSectionSkeleton("#top-manhwa-grid");
  showSectionSkeleton("#new-releases-grid");

  try {
    const primaryHeroFetch = await fetchAPI(
      `${KITSU_BASE}/anime?sort=-averageRating&page[limit]=4&include=genres`,
    );
    if (primaryHeroFetch && primaryHeroFetch.data) {
      const parsedHero = parseJsonApiResponse(primaryHeroFetch);
      buildHeroCarousel(parsedHero);
      renderCards(parsedHero.slice(0, 6), "#top-anime-grid", "anime");
    }
  } catch (e) {
    console.error("Hero display fault:", e);
  }

  fetchBackgroundPool(
    "anime",
    `${KITSU_BASE}/anime?sort=-averageRating&page[limit]=20&include=genres`,
    "#top-anime-grid",
    1,
  );
  fetchBackgroundPool(
    "manga",
    `${KITSU_BASE}/manga?filter[subtype]=manga&sort=-averageRating&page[limit]=20&include=genres`,
    "#top-manga-grid",
    1,
  );
  fetchBackgroundPool(
    "manhwa",
    `${KITSU_BASE}/manga?filter[subtype]=manhwa&sort=-averageRating&page[limit]=20&include=genres`,
    "#top-manhwa-grid",
    1,
  );

  triggerFreshReleasesServerSync();
  window.hasDashboardLoaded = true;
}

async function triggerFreshReleasesServerSync() {
  showSectionSkeleton("#new-releases-grid", 6);
  $("#releases-pagination-zone").removeClass("hidden");

  let url = `${KITSU_BASE}/anime?sort=-createdAt&page[limit]=6&include=genres`;
  if (selectedReleasesGenre !== "all") {
    url += `&filter[categories]=${selectedReleasesGenre}`;
  }

  try {
    const response = await fetchAPI(url);
    if (response && response.data) {
      const cleanBatch = parseJsonApiResponse(response);
      renderCards(cleanBatch, "#new-releases-grid", "anime");
      nextReleasesPageUrl = response.links?.next || null;
      if (!nextReleasesPageUrl)
        $("#releases-pagination-zone").addClass("hidden");
    }
  } catch (e) {
    console.error("Releases synchronization failure:", e);
  }
}

async function appendNextReleasesBatch() {
  if (!nextReleasesPageUrl) return;

  const btn = $(this).text("SYNCING BUFFER...").prop("disabled", true);
  showSectionSkeleton("#new-releases-grid", 6, true);

  try {
    const response = await fetchAPI(nextReleasesPageUrl);
    $(".skeleton-temp-node").remove();

    if (response && response.data) {
      const cleanBatch = parseJsonApiResponse(response);
      renderCards(cleanBatch, "#new-releases-grid", "anime", true);
      nextReleasesPageUrl = response.links?.next || null;
    }
  } catch (e) {
    console.error("Pagination load crash:", e);
  }

  btn.text("Load More Releases +").prop("disabled", false);
  if (!nextReleasesPageUrl) $("#releases-pagination-zone").addClass("hidden");
}

function executeServerSideReleasesFilter() {
  selectedReleasesGenre = $(this).val();
  triggerFreshReleasesServerSync();
}

async function fetchBackgroundPool(
  cacheKey,
  endpoint,
  gridSelector,
  pageIndex,
) {
  try {
    const response = await fetchAPI(endpoint);
    if (response && response.data) {
      const cleanBatch = parseJsonApiResponse(response);
      window.backgroundDataCache[cacheKey] = [
        ...window.backgroundDataCache[cacheKey],
        ...cleanBatch,
      ];

      if (pageIndex === 1) {
        renderCards(
          window.backgroundDataCache[cacheKey].slice(0, 6),
          gridSelector,
          cacheKey,
        );
      }

      if (pageIndex < 4 && response.links && response.links.next) {
        setTimeout(() => {
          fetchBackgroundPool(
            cacheKey,
            response.links.next,
            gridSelector,
            pageIndex + 1,
          );
        }, 1200);
      }
    }
  } catch (e) {
    console.error("Background runner execution error:", e);
  }
}

function parseJsonApiResponse(payload) {
  const included = payload.included || [];
  const genreMap = {};

  included.forEach((item) => {
    if (item.type === "genres") genreMap[item.id] = item.attributes.name;
  });

  return (payload.data || []).map((item) => {
    const relationshipIds = (item.relationships?.genres?.data || []).map(
      (rel) => rel.id,
    );
    const resolvedGenres = relationshipIds
      .map((id) => genreMap[id])
      .filter(Boolean);
    return { ...item, genresList: resolvedGenres };
  });
}

/**
 * Card Compiler Engine - Updated to handle opening inside target "_blank" new tabs
 */
function renderCards(dataArray, targetGridId, mediaType, appendMode = false) {
  const grid = $(targetGridId);
  if (!appendMode) grid.empty();

  if (!dataArray || dataArray.length === 0) {
    if (!appendMode)
      grid.html(
        '<p class="text-[10px] text-gray-400 uppercase py-12 text-center w-full col-span-full font-mono tracking-widest">// SYSTEM ERROR: NO ARCHIVE MATCHES LOCATED</p>',
      );
    return;
  }

  dataArray.forEach((item) => {
    const attr = item.attributes;
    const score = attr.averageRating
      ? `★ ${parseFloat(attr.averageRating).toFixed(1)}%`
      : "★ N/A";
    const titleText = attr.canonicalTitle || "Unknown Record";
    const thumbImg = attr.posterImage
      ? attr.posterImage.medium
      : "https://placehold.co/300x450?text=Missing+Cover";

    const genreBadges = (item.genresList || [])
      .map(
        (g) =>
          `<span class="bg-[#ff2a74]/10 text-[#ff2a74] text-[8px] font-bold px-1 rounded-sm border border-[#ff2a74]/20 uppercase">${g}</span>`,
      )
      .join(" ");

    // Open in a completely isolated browser tab layout
    grid.append(`
            <a href="#title-deck?id=${item.id}&type=${mediaType === "manhwa" ? "manga" : mediaType}" target="_blank" class="group relative bg-[#0b0d19]/90 border border-white/20 hover:border-[#ff2a74] transition-all duration-300 rounded-sm overflow-hidden flex flex-col h-full hover:-translate-y-1 shadow-lg">
                <div class="w-full h-44 cyber-matrix-loader relative overflow-hidden">
                    <img src="${thumbImg}" 
                         loading="lazy" 
                         onload="this.classList.remove('opacity-0'); this.parentElement.classList.remove('cyber-matrix-loader')" 
                         class="w-full h-full object-cover group-hover:scale-105 opacity-0 transition-all duration-500 relative z-10" 
                         alt="${titleText}">
                    <div class="absolute top-2 left-2 bg-black text-white text-[9px] font-black px-1.5 py-0.5 border border-white/40 z-20">
                        ${score}
                    </div>
                </div>
                <div class="p-3 flex flex-col flex-grow bg-[#111424]">
                    <h4 class="text-xs font-black uppercase tracking-tight text-white line-clamp-2 group-hover:text-[#00f0ff] flex-grow">${titleText}</h4>
                    <div class="flex flex-wrap gap-1 mt-2">${genreBadges}</div>
                </div>
            </a>
        `);
  });
}

function displayCachedArchiveList(type) {
  let bannerTitle = "Top High Contrast Strategic Anime Network Assets";
  if (type === "manga") bannerTitle = "Top Manga Document Collections";
  if (type === "manhwa") bannerTitle = "Top Korean Manhwa Feeds";

  $("#list-title").text(bannerTitle);

  const selector = $("#genre-selector").empty();
  MASTER_GENRES_REGISTRY.forEach((g) => {
    const isSelected = g === selectedActiveGenre ? "selected" : "";
    selector.append(
      `<option value="${g}" ${isSelected} class="bg-[#111424]">${g.toUpperCase()}</option>`,
    );
  });

  renderCards(window.backgroundDataCache[type] || [], "#full-list-grid", type);
}

async function executeServerSideGenreFilter() {
  selectedActiveGenre = $(this).val();
  showSectionSkeleton("#full-list-grid", 12);

  let filterUrl = `${KITSU_BASE}/${currentActiveViewType === "manhwa" ? "manga" : currentActiveViewType}?sort=-averageRating&page[limit]=20&include=genres`;
  if (currentActiveViewType === "manga") filterUrl += `&filter[subtype]=manga`;
  if (currentActiveViewType === "manhwa")
    filterUrl += `&filter[subtype]=manhwa`;
  if (selectedActiveGenre !== "all")
    filterUrl += `&filter[categories]=${selectedActiveGenre}`;

  try {
    const response = await fetchAPI(filterUrl);
    if (response && response.data) {
      const freshFilteredBatch = parseJsonApiResponse(response);
      renderCards(freshFilteredBatch, "#full-list-grid", currentActiveViewType);
    }
  } catch (e) {
    console.error("Filter drop execution error:", e);
  }
}

function buildHeroCarousel(animeArray) {
  const track = $("#carousel-track").empty();
  const indicatorsContainer = $("#carousel-indicators").empty();
  slideCount = animeArray.length;
  currentSlideIndex = 0;

  animeArray.forEach((item, index) => {
    const activeLayout = index === 0 ? "" : "opacity-0 pointer-events-none";
    const attr = item.attributes;
    const bannerImg = attr.coverImage
      ? attr.coverImage.large
      : attr.posterImage.large;

    track.append(`
            <div class="carousel-slide absolute inset-0 w-full h-full flex flex-col md:flex-row transition-all duration-500 ease-in-out ${activeLayout}" data-index="${index}">
                <div class="w-full md:w-1/2 h-44 md:h-full bg-black relative cyber-matrix-loader">
                    <img src="${bannerImg}" loading="lazy" onload="this.classList.remove('opacity-0'); this.parentElement.classList.remove('cyber-matrix-loader')" class="w-full h-full object-cover opacity-0 transition-opacity duration-700 relative z-10" alt="${attr.canonicalTitle}">
                    <div class="absolute inset-0 bg-gradient-to-t from-[#111424] via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#111424] z-20"></div>
                </div>
                <div class="w-full md:w-1/2 p-6 flex flex-col justify-center bg-[#111424] relative z-20">
                    <span class="text-[10px] font-black text-[#00f0ff] tracking-widest uppercase mb-1">// HERO ANCHOR OVERVIEW</span>
                    <h2 class="text-xl font-black text-white uppercase tracking-tight mb-2 line-clamp-2">${attr.canonicalTitle}</h2>
                    <p class="text-gray-400 text-xs line-clamp-3 mb-6">${attr.synopsis || "No tracking operational summary index found."}</p>
                    <div>
                        <a href="#title-deck?id=${item.id}&type=anime" target="_blank" class="bg-[#ff2a74] text-white font-black uppercase text-[10px] tracking-wider px-4 py-2 border border-white hover:bg-white hover:text-black transition-all inline-block">
                            Analyze All Metrics →
                        </a>
                    </div>
                </div>
            </div>
        `);

    const activeDotClass =
      index === 0 ? "bg-[#00f0ff] scale-125" : "bg-white/40 hover:bg-white";
    indicatorsContainer.append(`
            <button class="indicator-dot w-3 h-3 rounded-full transition-all duration-300 ${activeDotClass}" data-target-slide="${index}"></button>
        `);
  });

  startHeroTimer();
}

function jumpToSlide(targetIndex) {
  const slides = $(".carousel-slide");
  if (slides.length === 0) return;
  slides.eq(currentSlideIndex).addClass("opacity-0 pointer-events-none");
  currentSlideIndex = targetIndex;
  slides.eq(currentSlideIndex).removeClass("opacity-0 pointer-events-none");
  updateIndicatorDots();
}

function moveSlide(direction) {
  const slides = $(".carousel-slide");
  if (slides.length === 0) return;
  slides.eq(currentSlideIndex).addClass("opacity-0 pointer-events-none");
  currentSlideIndex = (currentSlideIndex + direction + slideCount) % slideCount;
  slides.eq(currentSlideIndex).removeClass("opacity-0 pointer-events-none");
  updateIndicatorDots();
}

function updateIndicatorDots() {
  $(".indicator-dot").each(function (idx) {
    if (idx === currentSlideIndex) {
      $(this)
        .removeClass("bg-white/40 hover:bg-white")
        .addClass("bg-[#00f0ff] scale-125");
    } else {
      $(this)
        .removeClass("bg-[#00f0ff] scale-125")
        .addClass("bg-white/40 hover:bg-white");
    }
  });
}

function startHeroTimer() {
  clearInterval(heroLoopInterval);
  heroLoopInterval = setInterval(() => {
    moveSlide(1);
  }, 3000);
}

function restartHeroTimer() {
  startHeroTimer();
}

/**
 * =========================================================================
 * NEW FUNCTION: Isolated Standalone Title Deck Deep Engine
 * =========================================================================
 * Downloads comprehensive structural data fields, maps distinct background textures,
 * and sets up direct read/watch endpoints.
 */
/**
 * =========================================================================
 * CORRECTED FUNCTION: Isolated Standalone Title Deck Deep Engine
 * =========================================================================
 * Dynamically switches inclusion payloads between anime and manga/manhwa
 * fields to eliminate connection drop syntax exceptions.
 */
async function loadIsolatedTitleDeck(id, type) {
  const loader = $("#deck-loading-placeholder").removeClass("hidden");
  const root = $("#deck-data-root").addClass("hidden");

  try {
    // Fix: Select correct sidebar parameters depending on media category types
    const includesParam =
      type === "anime" ? "genres,productions,episodes" : "genres,chapters";
    const payload = await fetchAPI(
      `${KITSU_BASE}/${type}/${id}?include=${includesParam}`,
    );
    const attr = payload.data.attributes;

    // Pick alternative background visual configurations dynamically
    const alternativeBackground = attr.coverImage
      ? attr.coverImage.large
      : attr.posterImage
        ? attr.posterImage.large
        : "";

    if (alternativeBackground) {
      $("body").css({
        // FIXED: Lowered overlay opacity (0.75 to 0.88) and shifted tint to a rich dark slate
        // This stops the underlying artwork from looking dull or completely grayed out.
        background: `linear-gradient(rgba(15, 18, 36, 0.75), rgba(11, 13, 24, 0.88)), url('${alternativeBackground}') no-repeat center center fixed`,
        "background-size": "cover",
      });
    }

    // Parse linked contextual metadata arrays safely
    const genres =
      (payload.included || [])
        .filter((i) => i.type === "genres")
        .map(
          (g) =>
            `<span class="bg-white/10 text-white text-xs px-3 py-1 font-bold tracking-wide uppercase border border-white/20">${g.attributes.name}</span>`,
        )
        .join(" ") || '<span class="text-gray-500">NONE CHRONICLED</span>';

    // Establish dynamic watch or read link extensions using standardized aggregators
    const queryToken = encodeURIComponent(attr.canonicalTitle);
    const externalActionUrl =
      type === "anime"
        ? `https://www.crunchyroll.com/search?q=${queryToken}`
        : `https://mangadex.org/search?q=${queryToken}`;
    const externalActionLabel =
      type === "anime"
        ? 'Launch Streaming Pipeline (Crunchyroll) <i class="fas fa-play ml-2 text-xs"></i>'
        : 'Open Reading Matrix (MangaDex) <i class="fas fa-book-open ml-2 text-xs"></i>';

    // Compile detail structure mapping all values
    root.html(`
            <!-- Header Identity Banner -->
            <div class="flex flex-col md:flex-row gap-8 items-start bg-[#111424]/95 border-2 border-white p-8 rounded-sm shadow-2xl relative overflow-hidden backdrop-blur-md">
                <div class="w-full md:w-64 h-96 flex-shrink-0 border-4 border-white shadow-xl bg-black overflow-hidden relative">
                    <img src="${attr.posterImage?.large || "https://placehold.co/400x600?text=Missing+Cover"}" class="w-full h-full object-cover" alt="Poster Image">
                </div>
                
                <div class="flex-grow space-y-6">
                    <div class="space-y-2">
                        <span class="text-[10px] font-mono tracking-widest text-[#00f0ff] uppercase block">// SYSTEM MANIFEST RECORD: ID_${payload.data.id}</span>
                        <h1 class="text-3xl md:text-4xl font-black text-white uppercase tracking-tighter">${attr.canonicalTitle}</h1>
                        <p class="text-sm text-gray-400 font-bold uppercase tracking-wider">${attr.titles?.ja_jp ? `Native Script: ${attr.titles.ja_jp}` : ""}</p>
                    </div>

                    <div class="flex flex-wrap gap-2">${genres}</div>

                    <!-- Primary External Call to Action Read/Watch Router -->
                    <div class="pt-2">
                        <a href="${externalActionUrl}" target="_blank" class="inline-block bg-[#ff2a74] text-white font-black text-xs uppercase tracking-widest px-6 py-3 border-2 border-white hover:bg-white hover:text-black hover:border-black transition-all shadow-[4px_4px_0px_#fff]">
                            ${externalActionLabel}
                        </a>
                    </div>
                </div>
            </div>

            <!-- Deep Analytical Structural Layout Grid -->
            <div class="grid grid-cols-1 md:grid-cols-3 gap-8">
                <!-- Col 1 & 2: Synopsis Text Frame -->
                <div class="md:col-span-2 bg-[#111424]/90 border border-white/20 p-6 rounded-sm backdrop-blur-md space-y-4">
                    <h3 class="text-sm font-black text-[#00f0ff] uppercase tracking-wider border-b border-white/10 pb-2">// Operational Synopsis Index</h3>
                    <p class="text-gray-300 text-sm leading-relaxed whitespace-pre-line">${attr.synopsis || "No tracking logs available for this manifest summary index."}</p>
                </div>

                <!-- Col 3: Comprehensive Metrics Summary -->
                <div class="bg-[#111424]/90 border border-white/20 p-6 rounded-sm backdrop-blur-md space-y-4">
                    <h3 class="text-sm font-black text-[#ff2a74] uppercase tracking-wider border-b border-white/10 pb-2">// Engine Analytics</h3>
                    <table class="w-full text-xs font-mono text-gray-400">
                        <tbody class="divide-y divide-white/5">
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">Global Rank:</td>
                                <td class="py-2.5 text-right text-yellow-400"># ${attr.ratingRank || "N/A"}</td>
                            </tr>
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">Popularity Index:</td>
                                <td class="py-2.5 text-right text-[#00f0ff]"># ${attr.popularityRank || "N/A"}</td>
                            </tr>
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">System Score:</td>
                                <td class="py-2.5 text-right text-white font-bold">${attr.averageRating ? `${parseFloat(attr.averageRating).toFixed(2)}%` : "N/A"}</td>
                            </tr>
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">Manifest Type:</td>
                                <td class="py-2.5 text-right uppercase text-gray-300">${attr.subtype || type}</td>
                            </tr>
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">Execution Span:</td>
                                <td class="py-2.5 text-right text-gray-300">${attr.startDate || "Unknown"} // ${attr.endDate || "Ongoing"}</td>
                            </tr>
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">Status Code:</td>
                                <td class="py-2.5 text-right uppercase text-green-400 font-bold">${attr.status || "Unknown"}</td>
                            </tr>
                            <tr>
                                <td class="py-2.5 font-bold uppercase text-white">${type === "anime" ? "Total Episodes:" : "Total Chapters:"}</td>
                                <td class="py-2.5 text-right text-white">${type === "anime" ? attr.episodeCount || "N/A" : attr.chapterCount || "N/A"}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        `);

    loader.addClass("hidden");
    root.removeClass("hidden");
  } catch (e) {
    console.error("Deep manifest compilation failure:", e);
    loader.html(
      '<p class="text-xs font-bold text-red-500 uppercase font-mono">[ // SYSTEM EXCEPTION CRITICAL: DATA CORRUPTION OR CONNECTION REFUSED DURING SYNC ]</p>',
    );
  }
}

function fetchAPI(url) {
  return new Promise((resolve, reject) => {
    $.ajax({
      url: url,
      method: "GET",
      dataType: "json",
      headers: {
        Accept: "application/vnd.api+json",
        "Content-Type": "application/vnd.api+json",
      },
      success: (data) => resolve(data),
      error: (err) => reject(err),
    });
  });
}
