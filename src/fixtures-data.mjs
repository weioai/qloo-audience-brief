// Hand-written sample data for the three built-in scenarios.
//
// Everything here is FICTIONAL. Named entities are obviously fake and every
// entity id starts with "fixture-" (seed tag ids are "urn:tag:fixture:..."). Nothing
// below was returned by Qloo; affinity and popularity numbers are illustrative.
// fixtures.mjs wraps this data in Qloo's documented response shapes (/v2/tags and
// /v2/insights) and stamps each response with FIXTURE_NOTE.

export const FIXTURE_NOTE =
  "Hand-written sample in Qloo's documented response shape. Not returned by Qloo. Affinity numbers are illustrative.";

export const SCENARIOS = [
  {
    id: "ramen-shop",
    label: "Neighbourhood ramen shop",
    business_name: "Example Ramen Bar (fixture)",
    site_summary:
      "Example Ramen Bar is a 24-seat neighbourhood ramen shop. House-made noodles, a rich pork broth and a vegetarian miso bowl, a short sake and beer list, open for lunch and late dinner. Counter seating, a small wall of vinyl records and rotating posters from local illustrators.",
    seeds: ["ramen", "lo-fi hip hop", "anime"],
  },
  {
    id: "bookstore-cafe",
    label: "Independent bookstore cafe",
    business_name: "Sample Pages Books & Coffee (fixture)",
    site_summary:
      "Sample Pages is an independent bookstore with a cafe counter. Staff-picked new and used books, a monthly fiction reading group, single-origin pour-over coffee and pastries, live acoustic evenings on Fridays. Quiet corners with armchairs and free Wi-Fi.",
    seeds: ["literary fiction", "jazz", "pour-over coffee"],
    city: "Example City",
  },
  {
    id: "yoga-studio",
    label: "Small yoga studio",
    business_name: "Example Flow Yoga Studio (fixture)",
    site_summary:
      "Example Flow is a small yoga studio with two rooms and classes from early morning to evening: gentle flow, yin and breathwork. Mats and props provided, tea bar in the lobby, monthly sound-bath evenings. Beginners welcome; classes cap at 14 people.",
    seeds: ["yoga", "ambient music", "plant-based food"],
  },
];

// Tag hits for the seed terms used by the scenarios (one top match each). Every seed
// here is a topic (a genre, a food, a hobby), so the fixtures answer through /v2/tags
// exactly as the live flow resolves topics; names carry "(fixture topic)".
export const SEED_HITS = {
  "ramen": { name: "Ramen (fixture topic)" },
  "lo-fi hip hop": { name: "Lo-fi hip hop (fixture topic)" },
  "anime": { name: "Anime (fixture topic)" },
  "literary fiction": { name: "Literary fiction (fixture topic)" },
  "jazz": { name: "Jazz (fixture topic)" },
  "pour-over coffee": { name: "Pour-over coffee (fixture topic)" },
  "yoga": { name: "Yoga (fixture topic)" },
  "ambient music": { name: "Ambient music (fixture topic)" },
  "plant-based food": { name: "Plant-based food (fixture topic)" },
};

// Per scenario, per domain: [name, illustrative affinity, illustrative popularity].
// Exactly the domains the planner asks for: [artist, movie, brand] without a
// city, [place, artist, brand] with a city.
export const DOMAIN_RESULTS = {
  "ramen-shop": {
    artist: [
      ["Sample Beatmaker A (fixture)", 0.93, 0.61],
      ["Example Lo-fi Collective (fixture)", 0.89, 0.55],
      ["Sample Vocalist B (fixture)", 0.84, 0.72],
      ["Example Late-Night Radio Duo (fixture)", 0.79, 0.48],
      ["Sample Producer C (fixture)", 0.74, 0.43],
    ],
    movie: [
      ["Example Noodle Stories (fixture)", 0.91, 0.64],
      ["Sample Anime Feature A (fixture)", 0.87, 0.81],
      ["Example Night Market Documentary (fixture)", 0.82, 0.5],
      ["Sample Slice-of-Life Series B (fixture)", 0.77, 0.58],
      ["Example Street Food Anthology (fixture)", 0.72, 0.46],
    ],
    brand: [
      ["Example Chili Oil Co. (fixture)", 0.9, 0.52],
      ["Sample Sake Brewery (fixture)", 0.85, 0.45],
      ["Example Streetwear Label (fixture)", 0.8, 0.67],
      ["Sample Vinyl Shop (fixture)", 0.75, 0.39],
      ["Example Ceramics Studio (fixture)", 0.7, 0.33],
    ],
  },
  "bookstore-cafe": {
    place: [
      ["Example Jazz Cellar (fixture)", 0.94, 0.49],
      ["Sample Record Store & Bar (fixture)", 0.88, 0.57],
      ["Example Reading Room (fixture)", 0.83, 0.44],
      ["Sample Roastery Taproom (fixture)", 0.78, 0.53],
      ["Example Print Shop (fixture)", 0.71, 0.31],
    ],
    artist: [
      ["Sample Jazz Trio A (fixture)", 0.92, 0.6],
      ["Example Quartet B (fixture)", 0.86, 0.51],
      ["Sample Saxophonist C (fixture)", 0.81, 0.56],
      ["Example Piano Duo (fixture)", 0.76, 0.42],
      ["Sample Vocal Ensemble (fixture)", 0.7, 0.38],
    ],
    brand: [
      ["Example Stationery Co. (fixture)", 0.9, 0.5],
      ["Sample Single-Origin Roasters (fixture)", 0.87, 0.47],
      ["Example Paperback Imprint (fixture)", 0.82, 0.54],
      ["Sample Tote Bag Maker (fixture)", 0.74, 0.35],
      ["Example Fountain Pen Makers (fixture)", 0.69, 0.3],
    ],
  },
  "yoga-studio": {
    artist: [
      ["Sample Ambient Composer A (fixture)", 0.95, 0.54],
      ["Example Drone Ensemble (fixture)", 0.88, 0.4],
      ["Sample Piano Textures B (fixture)", 0.83, 0.59],
      ["Example Field-Recording Project (fixture)", 0.77, 0.34],
      ["Sample Synth Meditations C (fixture)", 0.72, 0.41],
    ],
    movie: [
      ["Example Mountain Retreat Documentary (fixture)", 0.9, 0.45],
      ["Sample Slow Cinema Feature A (fixture)", 0.84, 0.38],
      ["Example Garden Year Documentary (fixture)", 0.8, 0.42],
      ["Sample Wellness Series B (fixture)", 0.75, 0.6],
      ["Example Quiet Drama (fixture)", 0.69, 0.5],
    ],
    brand: [
      ["Example Plant-Based Kitchen Co. (fixture)", 0.92, 0.55],
      ["Sample Oat Drink Brand (fixture)", 0.87, 0.68],
      ["Example Natural Cosmetics (fixture)", 0.81, 0.57],
      ["Sample Yoga Mat Maker (fixture)", 0.76, 0.46],
      ["Example Herbal Tea Co. (fixture)", 0.71, 0.43],
    ],
  },
};

// Narratives recorded once from a real model run over the fixture brief, using buildPrompt() from llm.mjs
// as it is now (system + user message, max_tokens 400, temperature 0.3; recorded_at is a UTC date).
// They are replayed exactly as the model wrote them; test/llm.test.mjs pins every citation to the brief.
// A scenario with no entry here has no recorded narrative and raises FixtureMiss in recorded mode.
export const RECORDED_NARRATIVES = {
  "ramen-shop": {
    text: "Our rich pork broth is made with care, inspired by the comforting sounds of Lo-fi hip hop. Inspired by: Lo-fi hip hop, Sample Beatmaker A (inference)\n\nWe're proud to serve house-made noodles in a variety of bowls, including a vegetarian miso option. Inspired by: Ramen, Example Noodle Stories (inference)\n\nOur small sake and beer list is curated to complement our menu, with options from local breweries like Sample Sake Brewery. Inspired by: Ramen, Sample Sake Brewery (inference)\n\nOur counter seating and rotating posters from local illustrators create a cozy atmosphere, reminiscent of scenes from Anime. Inspired by: Anime, Sample Anime Feature A (inference)",
    source: "recorded",
    model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    recorded_at: "2026-10-03",
    note: "Recorded once from @cf/meta/llama-3.3-70b-instruct-fp8-fast (Meta Llama 3.3 70B, via Cloudflare Workers AI) with the current buildPrompt() over the fixture brief above. It was generated from the hand-written fixture data, not from Qloo output, and is replayed as written.",
  },
  "bookstore-cafe": {
    text: "Find your new favorite book in our curated selection, paired with a perfect cup of pour-over coffee. Inspired by: Literary fiction, Pour-over coffee (inference)\nLive music and good company come together on Friday evenings, creating a unique atmosphere. Inspired by: Jazz, Example Jazz Cellar (fixture) (inference)\nCozy up with a great read and a warm cup of coffee in our quiet corners, featuring comfortable armchairs and free Wi-Fi. Inspired by: Literary fiction, Example Reading Room (fixture) (inference)\nEnjoy the smooth sounds of live acoustic music on Fridays, reminiscent of intimate jazz performances. Inspired by: Jazz, Sample Jazz Trio A (fixture) (inference)",
    source: "recorded",
    model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    recorded_at: "2026-10-03",
    note: "Recorded once from @cf/meta/llama-3.3-70b-instruct-fp8-fast (Meta Llama 3.3 70B, via Cloudflare Workers AI) with the current buildPrompt() over the fixture brief above. It was generated from the hand-written fixture data, not from Qloo output, and is replayed as written.",
  },
  "yoga-studio": {
    text: "Find your inner calm with our gentle flow classes, accompanied by soothing ambient music. Our peaceful atmosphere will help you unwind and focus on your breath. Inspired by: Ambient music, Sample Ambient Composer A (inference)\n\nNourish your body and soul with our plant-based options, inspired by the natural world. Refresh and rejuvenate with a cup of herbal tea from our lobby tea bar. Inspired by: Plant-based food, Example Plant-Based Kitchen Co. (inference)\n\nImmerse yourself in the serene surroundings of our yoga studio, reminiscent of a mountain retreat. Let go of stress and tension with our expertly guided classes. Inspired by: Yoga, Example Mountain Retreat Documentary (inference)\n\nEscape the hustle and bustle of daily life with our sound-bath evenings, featuring calming music and soothing textures. Inspired by: Example Drone Ensemble, Example Field-Recording Project (inference)",
    source: "recorded",
    model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    recorded_at: "2026-10-03",
    note: "Recorded once from @cf/meta/llama-3.3-70b-instruct-fp8-fast (Meta Llama 3.3 70B, via Cloudflare Workers AI) with the current buildPrompt() over the fixture brief above. It was generated from the hand-written fixture data, not from Qloo output, and is replayed as written.",
  },
};
