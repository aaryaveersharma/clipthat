# ClipThat — Keyword Research & SEO Architecture Strategy

This document defines the search-intent taxonomy, keyword clusters, and anti-cannibalization page mapping for **ClipThat (`https://clipthat.in`)**.

> **Data Integrity Note**: Monthly search volumes and keyword difficulty scores are **not fabricated** and are marked `Unverified (no live keyword API data)` until connected to Google Search Console or a third-party keyword provider.
> **Copyright & Compliance Policy**: ClipThat is positioned exclusively for videos creators own or have permission to repurpose (original channels, licensed media, authorized commentary, podcasts, streams, and educational recordings).
> **Pricing Accuracy Note**: Live pricing is pay-as-you-go at **₹249 for 10 tokens (~50 Shorts; 0.2 tokens per Short)** with custom top-ups from **₹99 to ₹10,000**. No misleading "$1 unlimited" or fabricated subscription comparisons are used.

---

## 1. Anti-Cannibalization Page Mapping

| Route | Primary Search Intent | Focus Topic Cluster |
|---|---|---|
| `/` | Core brand & general repurposing | Long-form video to captioned 9:16 vertical Shorts, auto-reframing, AI hook detection |
| `/gaming` | Gaming & livestream creators | Gameplay to Shorts, Twitch/YouTube/Kick VOD clips, corner facecam PiP layout |
| `/podcast` | Podcasts, interviews & talks | Podcast to Shorts, conversational hooks, speaker tracking, multilingual captions |
| `/pricing` | Affordability & commercial | Pay-as-you-go tokens, no monthly subscription, cost per Short, refund safety |
| `/buy-tokens` | Transactional checkout | Purchasing ClipThat token bundles via Razorpay or PayPal |
| `/clipper-hub` | Community & waitlist | Clipping-channel creator community waitlist and cohorts |
| `/referral` | Growth & creator sharing | Referral invite links and token rewards |
| `/support` | Informational & FAQs | Technical limits, duration caps, cloud library, refunds (`FAQPage` schema) |

Private/authenticated routes (`/dashboard`, `/admin`, `/settings`, `/your-videos`, `/generations`, `/generate/*`, `/auth`, `/signup`) are excluded from `robots.txt` and tagged `noindex, nofollow`.

---

## 2. Group A: Niche-Specific Clipping Keywords (105 Queries)

*Search volume & KD: Unverified (no live keyword tool API connected).*

| # | Keyword | Intent | Niche / Vertical | Target Page | Volume |
|---|---|---|---|---|---|
| 1 | Clipping tool for gaming videos | Commercial Investigation | Gaming | `/gaming` | Unverified |
| 2 | Gaming video to Shorts converter | Transactional | Gaming | `/gaming` | Unverified |
| 3 | AI highlight generator for gaming | Commercial Investigation | Gaming | `/gaming` | Unverified |
| 4 | Stream to TikTok clips | Transactional | Streaming | `/gaming` | Unverified |
| 5 | Twitch VOD to YouTube Shorts converter | Transactional | Streaming | `/gaming` | Unverified |
| 6 | AI clipping tool for streamers | Commercial Investigation | Streaming | `/gaming` | Unverified |
| 7 | Valorant clutch clip to TikTok maker | Tool | Gaming | `/gaming` | Unverified |
| 8 | Minecraft highlights vertical video maker | Tool | Gaming | `/gaming` | Unverified |
| 9 | Warzone gameplay clipping tool | Tool | Gaming | `/gaming` | Unverified |
| 10 | Corner facecam gaming vertical video editor | Product Feature | Gaming | `/gaming` | Unverified |
| 11 | Fortnite stream highlight clipper | Tool | Gaming | `/gaming` | Unverified |
| 12 | Apex Legends montage Shorts generator | Tool | Gaming | `/gaming` | Unverified |
| 13 | GTA RP livestream clip maker | Tool | Gaming | `/gaming` | Unverified |
| 14 | CS2 gameplay to Reels converter | Tool | Gaming | `/gaming` | Unverified |
| 15 | Esports tournament highlight clipper | Commercial Investigation | Esports | `/gaming` | Unverified |
| 16 | Kick stream to vertical clips tool | Transactional | Streaming | `/gaming` | Unverified |
| 17 | YouTube gaming livestream clip cutter | Tool | Gaming | `/gaming` | Unverified |
| 18 | Gameplay walkthrough to Shorts converter | Tool | Gaming | `/gaming` | Unverified |
| 19 | Gaming reaction facecam split screen tool | Product Feature | Gaming | `/gaming` | Unverified |
| 20 | Clipping tool for speedrun videos | Tool | Gaming | `/gaming` | Unverified |
| 21 | Clipping tool for podcasts | Commercial Investigation | Podcasts | `/podcast` | Unverified |
| 22 | Podcast to YouTube Shorts | Transactional | Podcasts | `/podcast` | Unverified |
| 23 | Podcast video clipping software | Commercial Investigation | Podcasts | `/podcast` | Unverified |
| 24 | Clipping tool for podcasts with subtitles | Feature-Specific | Podcasts | `/podcast` | Unverified |
| 25 | Long interview to short clips | Transactional | Interviews | `/podcast` | Unverified |
| 26 | Clipping tool for interviews | Commercial Investigation | Interviews | `/podcast` | Unverified |
| 27 | Podcast soundbite to Instagram Reels | Transactional | Podcasts | `/podcast` | Unverified |
| 28 | Multi-speaker podcast clipping tool | Product Feature | Podcasts | `/podcast` | Unverified |
| 29 | Video podcast highlight generator | Tool | Podcasts | `/podcast` | Unverified |
| 30 | Auto caption podcast clips into Shorts | Feature-Specific | Podcasts | `/podcast` | Unverified |
| 31 | Podcast episode to TikTok clips | Transactional | Podcasts | `/podcast` | Unverified |
| 32 | Founder interview clip generator | Tool | Business Podcasts | `/podcast` | Unverified |
| 33 | Roundtable discussion clipping software | Tool | Talk Shows | `/podcast` | Unverified |
| 34 | Q&A session highlight clipper | Tool | Podcasts | `/podcast` | Unverified |
| 35 | Hindi podcast to Hinglish Shorts tool | Localized Tool | Regional Podcasts | `/podcast` | Unverified |
| 36 | Arabic podcast vertical clip generator | Localized Tool | Regional Podcasts | `/podcast` | Unverified |
| 37 | Telugu interview to Shorts converter | Localized Tool | Regional Podcasts | `/podcast` | Unverified |
| 38 | Malayalam podcast clip maker with captions | Localized Tool | Regional Podcasts | `/podcast` | Unverified |
| 39 | Tamil talk show vertical Shorts tool | Localized Tool | Regional Podcasts | `/podcast` | Unverified |
| 40 | Urdu podcast Roman caption clipper | Localized Tool | Regional Podcasts | `/podcast` | Unverified |
| 41 | Movie commentary clipping tool | Commercial Investigation | Entertainment | `/` | Unverified |
| 42 | TV show review video clipping tool | Commercial Investigation | Entertainment | `/` | Unverified |
| 43 | Authorized film commentary Shorts maker | Tool | Entertainment | `/` | Unverified |
| 44 | Anime review video clip cutter | Tool | Entertainment | `/` | Unverified |
| 45 | Video essay soundbite extractor | Tool | Video Essays | `/` | Unverified |
| 46 | Clipping tool for video essays | Commercial Investigation | Video Essays | `/` | Unverified |
| 47 | Film breakdown vertical clip editor | Tool | Entertainment | `/` | Unverified |
| 48 | Entertainment talk show Shorts tool | Tool | Entertainment | `/` | Unverified |
| 49 | Clipping tool for educational videos | Commercial Investigation | Education | `/` | Unverified |
| 50 | Lecture video to vertical Shorts tool | Tool | Education | `/` | Unverified |
| 51 | Online course highlight clip generator | Commercial Investigation | Education | `/` | Unverified |
| 52 | Educational explainer to YouTube Shorts | Transactional | Education | `/` | Unverified |
| 53 | Science video clip maker with captions | Tool | Education | `/` | Unverified |
| 54 | History explainer to vertical Reels | Tool | Education | `/` | Unverified |
| 55 | Language learning lesson clip generator | Tool | Education | `/` | Unverified |
| 56 | Math tutorial short clip cutter | Tool | Education | `/` | Unverified |
| 57 | Coding tutorial to 60 second Reels | Tool | Technology | `/` | Unverified |
| 58 | Exam prep lecture highlight clipper | Tool | Education | `/` | Unverified |
| 59 | Clipping tool for webinars | Commercial Investigation | B2B / Business | `/` | Unverified |
| 60 | Webinar recording to LinkedIn video clips | Transactional | Business | `/` | Unverified |
| 61 | Zoom recording to vertical Shorts | Tool | Business | `/` | Unverified |
| 62 | Keynote speech highlight cutter | Tool | Business | `/` | Unverified |
| 63 | Executive interview soundbite generator | Tool | Business | `/` | Unverified |
| 64 | SaaS product demo video clipper | Tool | Business | `/` | Unverified |
| 65 | Conference panel discussion clip maker | Tool | Business | `/` | Unverified |
| 66 | Marketing workshop to short clips | Tool | Business | `/` | Unverified |
| 67 | Startup pitch talk to Instagram Reels | Tool | Business | `/` | Unverified |
| 68 | Coaching call replay clip extractor | Tool | Coaching | `/` | Unverified |
| 69 | Clipping tool for reaction videos | Commercial Investigation | Reaction Content | `/` | Unverified |
| 70 | Reaction video to TikTok converter | Transactional | Reaction Content | `/` | Unverified |
| 71 | Commentary video vertical crop tool | Tool | Commentary | `/` | Unverified |
| 72 | Music reaction clip maker for Shorts | Tool | Reaction Content | `/` | Unverified |
| 73 | Debate video highlight clipping tool | Tool | Discussion | `/` | Unverified |
| 74 | Panel discussion vertical video editor | Tool | Discussion | `/` | Unverified |
| 75 | Clipping tool for livestreams | Commercial Investigation | Livestreams | `/gaming` | Unverified |
| 76 | YouTube Live stream to vertical clips | Transactional | Livestreams | `/gaming` | Unverified |
| 77 | IRL stream highlight cutter | Tool | Livestreams | `/gaming` | Unverified |
| 78 | Charity livestream replay clipper | Tool | Livestreams | `/gaming` | Unverified |
| 79 | Co-stream commentary clip generator | Tool | Livestreams | `/gaming` | Unverified |
| 80 | Clipping tool for sports videos | Commercial Investigation | Sports | `/` | Unverified |
| 81 | Football analysis video highlight tool | Tool | Sports | `/` | Unverified |
| 82 | Cricket commentary podcast to Shorts | Tool | Sports | `/podcast` | Unverified |
| 83 | Basketball breakdown vertical clip maker | Tool | Sports | `/` | Unverified |
| 84 | MMA analysis show to TikTok clips | Tool | Sports | `/` | Unverified |
| 85 | Fitness workout tutorial clipping tool | Tool | Fitness | `/` | Unverified |
| 86 | Nutrition explainer to vertical Reels | Tool | Health & Fitness | `/` | Unverified |
| 87 | Clipping tool for tutorials | Commercial Investigation | Tutorials | `/` | Unverified |
| 88 | DIY walkthrough to 60 second Shorts | Tool | Tutorials | `/` | Unverified |
| 89 | Cooking tutorial vertical clip editor | Tool | Food | `/` | Unverified |
| 90 | Design software tutorial Shorts maker | Tool | Tutorials | `/` | Unverified |
| 91 | Photography guide clip generator | Tool | Tutorials | `/` | Unverified |
| 92 | Tech review video soundbite clipper | Tool | Tech Reviews | `/` | Unverified |
| 93 | Smartphone unboxing to Shorts tool | Tool | Tech Reviews | `/` | Unverified |
| 94 | Automotive review vertical clip maker | Tool | Automotive | `/` | Unverified |
| 95 | Vlog to vertical Shorts converter | Tool | Vlogs | `/` | Unverified |
| 96 | Travel vlog highlight reel generator | Tool | Vlogs | `/` | Unverified |
| 97 | Daily vlog best moments clipper | Tool | Vlogs | `/` | Unverified |
| 98 | News discussion video clipping software | Commercial Investigation | News & Media | `/` | Unverified |
| 99 | Current affairs debate clip extractor | Tool | News & Media | `/` | Unverified |
| 100 | Personal finance explainer to Shorts | Tool | Finance | `/` | Unverified |
| 101 | Investing podcast soundbite maker | Tool | Finance | `/podcast` | Unverified |
| 102 | Book summary channel Shorts generator | Tool | Education | `/` | Unverified |
| 103 | Real estate walkthrough clip cutter | Tool | Real Estate | `/` | Unverified |
| 104 | Stand-up comedy set vertical clip maker | Tool | Comedy | `/` | Unverified |
| 105 | Documentary narration Shorts converter | Tool | Documentary | `/` | Unverified |

---

## 3. Group B: Commercial, Affordability & Product-Intent Keywords (105 Queries)

*Search volume & KD: Unverified (no live keyword tool API connected).*

| # | Keyword | Intent | Funnel Stage | Target Page | Volume |
|---|---|---|---|---|---|
| 1 | Affordable video clipping tool | Commercial Investigation | Mid / Bottom | `/pricing` | Unverified |
| 2 | Affordable clipping options | Commercial Investigation | Mid | `/pricing` | Unverified |
| 3 | Clip long videos into Shorts | Transactional | High Intent | `/` | Unverified |
| 4 | Turn long videos into short videos | Transactional | High Intent | `/` | Unverified |
| 5 | AI video clipping software | Commercial Investigation | High Intent | `/` | Unverified |
| 6 | Cheap AI video editor for Shorts | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 7 | Automatic Shorts generator | Transactional | High Intent | `/` | Unverified |
| 8 | Long video to Shorts converter | Transactional | High Intent | `/` | Unverified |
| 9 | Generate Shorts from YouTube videos | Transactional | High Intent | `/` | Unverified |
| 10 | Best affordable clipping tool | Commercial Investigation | Evaluation | `/pricing` | Unverified |
| 11 | AI-powered video repurposing tool | Commercial Investigation | Top / Mid | `/` | Unverified |
| 12 | Create Shorts without manual editing | Informational / Tool | High Intent | `/` | Unverified |
| 13 | Automatic video highlight generator | Tool | Top / Mid | `/` | Unverified |
| 14 | Video clipping tool for creators | Commercial Investigation | Mid | `/` | Unverified |
| 15 | Video clipping tool no subscription | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 16 | Pay as you go video clipping tool | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 17 | Pay per clip AI video editor | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 18 | No monthly fee Shorts generator | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 19 | Non-expiring credits video clipper | Product Feature | Bottom | `/pricing` | Unverified |
| 20 | Low cost AI video clipping platform | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 21 | Affordable alternative to expensive clipping software | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 22 | Budget friendly YouTube Shorts maker | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 23 | Opus Clip affordable alternative | Comparative | Bottom | `/pricing` | Unverified |
| 24 | Klap alternative pay per video | Comparative | Bottom | `/pricing` | Unverified |
| 25 | Vidyo alternative no subscription | Comparative | Bottom | `/pricing` | Unverified |
| 26 | Submagic alternative with auto clipping | Comparative | Bottom | `/pricing` | Unverified |
| 27 | Vizard alternative pay as you go | Comparative | Bottom | `/pricing` | Unverified |
| 28 | Rs 249 video clipping token bundle | Localized Transactional | Direct | `/pricing` | Unverified |
| 29 | Clipping tool accepting Razorpay UPI | Localized Commercial | Bottom | `/buy-tokens` | Unverified |
| 30 | Video clipping tool accepting PayPal | Commercial Investigation | Bottom | `/buy-tokens` | Unverified |
| 31 | ClipThat token cost per Short | Product-Specific | Evaluation | `/pricing` | Unverified |
| 32 | Buy video clipping tokens online | Transactional | Direct | `/buy-tokens` | Unverified |
| 33 | Automatic refund video clipping platform | Commercial Trust | Bottom | `/pricing` | Unverified |
| 34 | Transparent AI video clipping pricing | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 35 | No watermark Shorts generator | Commercial Investigation | Evaluation | `/pricing` | Unverified |
| 36 | Automatic 9:16 subject tracking tool | Feature-Specific | Evaluation | `/` | Unverified |
| 37 | Auto reframe horizontal video to 9:16 | Tool | High Intent | `/` | Unverified |
| 38 | Convert 16:9 video to vertical online | Transactional | High Intent | `/` | Unverified |
| 39 | Active speaker tracking video clipper | Feature-Specific | Evaluation | `/podcast` | Unverified |
| 40 | Adaptive letterbox vertical video converter | Feature-Specific | Evaluation | `/` | Unverified |
| 41 | Smart facecam split layout generator | Feature-Specific | Evaluation | `/gaming` | Unverified |
| 42 | 60 second Shorts generator from YouTube | Feature-Specific | High Intent | `/` | Unverified |
| 43 | AI video hook detection software | Feature-Specific | Evaluation | `/podcast` | Unverified |
| 44 | Auto split long video at sentence boundaries | Feature-Specific | Evaluation | `/` | Unverified |
| 45 | Batch generate 5 Shorts from one link | Feature-Specific | High Intent | `/` | Unverified |
| 46 | Turn 30 minute YouTube video into Shorts | Transactional | High Intent | `/` | Unverified |
| 47 | Turn 1 hour video into vertical clips | Transactional | High Intent | `/` | Unverified |
| 48 | Paste YouTube URL generate Shorts | Transactional | High Intent | `/` | Unverified |
| 49 | Cloud video clipping tool no download | Commercial Investigation | Evaluation | `/` | Unverified |
| 50 | Browser based AI video clipper | Commercial Investigation | Mid | `/` | Unverified |
| 51 | Add captions to video clips automatically | Feature-Specific | High Intent | `/` | Unverified |
| 52 | Word by word animated subtitles online | Feature-Specific | High Intent | `/` | Unverified |
| 53 | Burned in subtitles vertical MP4 generator | Feature-Specific | High Intent | `/` | Unverified |
| 54 | Dynamic Shorts captions custom fonts | Feature-Specific | High Intent | `/` | Unverified |
| 55 | Bebas Neue caption style video maker | Feature-Specific | Evaluation | `/` | Unverified |
| 56 | Bangers font gaming caption generator | Feature-Specific | Evaluation | `/gaming` | Unverified |
| 57 | Live subtitle style preview before rendering | Product Feature | Evaluation | `/` | Unverified |
| 58 | Custom subtitle color and outline editor | Feature-Specific | Mid | `/` | Unverified |
| 59 | Background box captions for Shorts | Feature-Specific | Mid | `/` | Unverified |
| 60 | Top middle bottom caption placement tool | Feature-Specific | Mid | `/` | Unverified |
| 61 | Hinglish subtitles video clipping tool | Localized Feature | High Intent | `/podcast` | Unverified |
| 62 | Hindi Devanagari to Hinglish caption tool | Localized Feature | High Intent | `/podcast` | Unverified |
| 63 | Roman Urdu caption generator for Shorts | Localized Feature | High Intent | `/podcast` | Unverified |
| 64 | Arabic RTL captions vertical video tool | Localized Feature | High Intent | `/podcast` | Unverified |
| 65 | Mixed Arabic English subtitles generator | Localized Feature | Evaluation | `/podcast` | Unverified |
| 66 | Telugu native script caption clipper | Localized Feature | High Intent | `/podcast` | Unverified |
| 67 | Malayalam video subtitle Shorts generator | Localized Feature | High Intent | `/podcast` | Unverified |
| 68 | Tamil script auto caption video tool | Localized Feature | High Intent | `/podcast` | Unverified |
| 69 | Kannada subtitle video clipping tool | Localized Feature | Evaluation | `/podcast` | Unverified |
| 70 | Bengali caption vertical video generator | Localized Feature | Evaluation | `/podcast` | Unverified |
| 71 | Gujarati subtitle auto clipper | Localized Feature | Evaluation | `/podcast` | Unverified |
| 72 | Punjabi Gurmukhi caption clip maker | Localized Feature | Evaluation | `/podcast` | Unverified |
| 73 | Multilingual AI Shorts generator | Commercial Investigation | High Intent | `/podcast` | Unverified |
| 74 | Automatic speech language detection clipper | Feature-Specific | Evaluation | `/` | Unverified |
| 75 | Fast cloud rendering Shorts generator | Commercial Investigation | Evaluation | `/` | Unverified |
| 76 | Export 1080x1920 Full HD vertical Shorts | Feature-Specific | High Intent | `/` | Unverified |
| 77 | Download all generated clips as ZIP | Feature-Specific | Evaluation | `/` | Unverified |
| 78 | Permanent cloud video library for Shorts | Feature-Specific | Evaluation | `/` | Unverified |
| 79 | Make Instagram Reels from YouTube videos | Transactional | High Intent | `/` | Unverified |
| 80 | Make TikTok clips from long YouTube videos | Transactional | High Intent | `/` | Unverified |
| 81 | YouTube to YouTube Shorts auto converter | Transactional | High Intent | `/` | Unverified |
| 82 | Repurpose YouTube videos for LinkedIn | Commercial Investigation | Mid | `/` | Unverified |
| 83 | Cross-post long video as short clips | Informational / Tool | Mid | `/` | Unverified |
| 84 | Short form content automation software | Commercial Investigation | Mid | `/` | Unverified |
| 85 | Social media video repurposing tool | Commercial Investigation | Top / Mid | `/` | Unverified |
| 86 | Video clipping tool for social media managers | Commercial Investigation | B2B | `/pricing` | Unverified |
| 87 | Video clipping workflow for agencies | Commercial Investigation | B2B | `/pricing` | Unverified |
| 88 | Scale short form posting without editors | Informational | Top / Mid | `/` | Unverified |
| 89 | Automated video highlight cutter online | Tool | High Intent | `/` | Unverified |
| 90 | Save hours editing YouTube Shorts | Informational | Top | `/` | Unverified |
| 91 | AI clip title and hook generator | Feature-Specific | Mid | `/` | Unverified |
| 92 | Vertical video maker for solo creators | Commercial Investigation | Mid | `/pricing` | Unverified |
| 93 | Affordable tool for clipping channels | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 94 | Join ClipThat Clipper Hub waitlist | Navigational / Transactional | Direct | `/clipper-hub` | Unverified |
| 95 | Clipping page creator community hub | Community | Mid | `/clipper-hub` | Unverified |
| 96 | ClipThat referral program earn tokens | Navigational | Direct | `/referral` | Unverified |
| 97 | Free referral tokens for video clipping | Incentive | Mid | `/referral` | Unverified |
| 98 | ClipThat support and technical FAQs | Informational | Direct | `/support` | Unverified |
| 99 | ClipThat video duration limit FAQ | Informational | Direct | `/support` | Unverified |
| 100 | ClipThat refund policy for failed jobs | Informational / Trust | Bottom | `/support` | Unverified |
| 101 | Pay per minute alternative for video clips | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 102 | One time payment video clipping software | Commercial Investigation | Bottom | `/pricing` | Unverified |
| 103 | Affordable Indian AI video clipping tool | Localized Commercial | Bottom | `/pricing` | Unverified |
| 104 | Mobile friendly YouTube to Shorts clipper | Feature-Specific | Mid | `/` | Unverified |
| 105 | Create vertical clips with auto subtitles | Transactional | High Intent | `/` | Unverified |

---

## 4. Internal Link Graph & Crawlability

- Public pages (`/`, `/pricing`, `/gaming`, `/podcast`, `/clipper-hub`, `/referral`, `/support`, `/buy-tokens`) are linked from the navigation drawer and footer and listed in `/sitemap.xml`.
- `BreadcrumbList` JSON-LD is deployed on `/pricing`, `/gaming`, `/podcast`, `/clipper-hub`, and `/support`.
- `Organization`, `WebSite`, and `SoftwareApplication` JSON-LD live in `app/layout.tsx` (no unverified `sameAs` links, no fabricated dates).
- `Product` JSON-LD lives on `/pricing` (no fabricated `priceValidUntil`).
- `FAQPage` JSON-LD lives on `/support`.
- `middleware.ts` explicitly excludes `robots.txt`, `sitemap.xml`, `site.webmanifest`, and static metadata extensions so crawlers receive direct responses without Supabase auth checks.
