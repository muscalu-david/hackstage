// Shared data contracts mirrored from backend/droploop/models.py.
// JSDoc @typedef definitions only (no runtime code).

/**
 * @typedef {'live_stage' | 'crowd' | 'backstage' | 'other'} ClipKind
 */

/**
 * @typedef {'close_up' | 'medium' | 'wide'} ShotScale
 */

/**
 * @typedef {'pending' | 'processing' | 'ok' | 'failed'} ClipStatus
 */

/**
 * @typedef {'idle' | 'running' | 'done' | 'failed'} JobState
 */

/**
 * @typedef {Object} JobStatus
 * @property {JobState} state
 * @property {string} [stage]
 * @property {number} [done]
 * @property {number} [total]
 * @property {string | null} [error]
 */

/**
 * @typedef {Object} Alignment
 * @property {string} [clip_id]
 * @property {number} clip_start - Seconds in the clip timeline
 * @property {number} master_start - Seconds on the master timeline
 * @property {number} duration - Matched duration in seconds
 * @property {number} confidence - 0..1 confidence score
 * @property {number} [start] - Alias for master_start (UI convenience)
 * @property {number} [end] - Alias for master_start + duration
 */

/**
 * @typedef {Object} Clip
 * @property {string} id
 * @property {string} name
 * @property {string | null} [url] - Playback URL (/files/... or blob:)
 * @property {string | null} [thumbnail_url] - Middle keyframe thumbnail URL
 * @property {ClipStatus} status
 * @property {number} [duration]
 * @property {number} [width]
 * @property {number} [height]
 * @property {boolean} [has_audio]
 * @property {ClipKind} [kind]
 * @property {ShotScale} [shot_scale]
 * @property {boolean} [performer_visible]
 * @property {number} [quality] - 1..5
 * @property {string[]} [issues]
 * @property {string} [description]
 * @property {number | null} [conf] - Alignment confidence (0..1)
 * @property {boolean} [lip] - True if confidence >= ALIGN_MIN_CONFIDENCE
 * @property {Alignment | null} [align]
 * @property {string | null} [error]
 */

/**
 * @typedef {Object} Master
 * @property {string} name
 * @property {string | null} [url] - Audio URL (/files/... or blob:)
 * @property {number} [duration]
 * @property {number} [bpm]
 * @property {number[]} [peaks] - Normalized amplitude peaks (0..1)
 */

/**
 * @typedef {Object} BeatGrid
 * @property {number} bpm
 * @property {number[]} beats - Beat timestamps in seconds on master
 * @property {number[]} downbeats - Bar-start timestamps in seconds on master
 */

/**
 * @typedef {Object} Hook
 * @property {string} id
 * @property {number} start - Seconds on master
 * @property {number} end - Seconds on master
 * @property {number | null} score - 0..1 candidate score
 * @property {string} reason
 * @property {string} [lyrics]
 */

/**
 * @typedef {Object} Shot
 * @property {number} i
 * @property {number} clip_start
 * @property {number} master_start
 * @property {number} duration
 * @property {number} start - Alias for master_start
 * @property {number} end - Alias for master_start + duration
 * @property {string} clip_id
 * @property {string} clip_name
 * @property {string | null} [url]
 * @property {boolean} lip
 */

/**
 * @typedef {Object} EditPlan
 * @property {string} hook_id
 * @property {number} beats_per_shot
 * @property {ShotScale} first_shot
 * @property {Shot[]} shots
 */

/**
 * @typedef {Object} Variant
 * @property {string} id
 * @property {string} name
 * @property {Hook} hook
 * @property {string} lang - e.g. 'RO' | 'EN' | 'ES' | 'TR'
 * @property {ShotScale} first_shot
 * @property {number} beats_per_shot
 * @property {string} text - Overlay hook text
 * @property {string} [caption] - Post description
 * @property {string[]} [hashtags]
 * @property {string} params - Human-readable parameter summary
 * @property {Shot[]} shots
 * @property {string | null} [video_url] - Rendered 9:16 MP4 URL (/files/...)
 * @property {string | null} [thumbnail_url]
 * @property {'rendering' | 'ready' | 'failed'} [status]
 * @property {boolean} [corrected]
 */

/**
 * @typedef {Object} TrafficSource
 * @property {string} source
 * @property {number} pct
 */

/**
 * @typedef {Object} VideoMetrics
 * @property {string} [file]
 * @property {number} views
 * @property {number} avg_watch - Average watch time in seconds
 * @property {number} completion - Completion rate percentage (0..100)
 * @property {number} drop_at_2s - Percentage of viewers lost by 2s
 * @property {Array<[number, number]>} retention - Pairs of [seconds, percent]
 * @property {TrafficSource[]} [traffic_sources]
 */

/**
 * @typedef {Object} NextVariantParams
 * @property {ShotScale} first_shot
 * @property {number} max_words
 * @property {number} beats_per_shot
 * @property {string} [hook_id]
 * @property {string} [text_style]
 */

/**
 * @typedef {Object} Diagnosis
 * @property {string[]} problems
 * @property {NextVariantParams} next
 */

/**
 * @typedef {Object} Analysis
 * @property {number} duration
 * @property {number} bpm
 * @property {number[]} [beats]
 * @property {number[]} [downbeats]
 * @property {number[]} peaks
 * @property {Hook[]} hooks
 * @property {string} [lyrics]
 */

/**
 * @typedef {Object} Project
 * @property {string} id
 * @property {string} title
 * @property {Master} master
 * @property {Clip[]} clips
 * @property {Analysis | null} analysis
 * @property {Variant[]} [variants]
 * @property {JobStatus} [job]
 */

export {};
