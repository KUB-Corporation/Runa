package com.kubcorporation.runa

import android.content.Context

object RunaPrefs {
  private const val PREFERENCES = "runa_native"
  private const val KEY_QUEUE = "selected_queue"
  private const val KEY_STATUS = "status_json"
  private const val KEY_STATUS_HASH = "status_hash"
  private const val KEY_STATUS_UPDATED_AT = "status_updated_at"
  private const val KEY_LAST_FAST_SYNC_ATTEMPT = "last_fast_sync_attempt_ms"

  private const val KEY_SCHEDULE_NOTIFY = "schedule_notify_enabled"
  private const val KEY_POWER_EVENT_NOTIFY = "power_event_notify_enabled"
  private const val KEY_WARN_15MIN = "warn_15min_enabled"

  private const val KEY_LAST_REMINDED_TARGET = "last_reminded_target_ms"
  private const val KEY_LAST_POWER_EVENT = "last_power_event_key"
  private const val KEY_LAST_TOMORROW_NOTIFY = "last_tomorrow_notify_key"
  private const val KEY_LAST_CHANGE_NOTIFY = "last_change_notify_hash"

  private fun preferences(context: Context) =
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  fun selectedQueue(context: Context): String? =
    preferences(context).getString(KEY_QUEUE, null)

  fun setSelectedQueue(context: Context, queue: String?) {
    preferences(context).edit().apply {
      if (queue.isNullOrBlank()) remove(KEY_QUEUE) else putString(KEY_QUEUE, queue)
    }.apply()
  }

  fun scheduleJson(context: Context): String? =
    preferences(context).getString(KEY_STATUS, null)

  fun statusHash(context: Context): String? =
    preferences(context).getString(KEY_STATUS_HASH, null)

  fun statusUpdatedAtMs(context: Context): Long =
    preferences(context).getLong(KEY_STATUS_UPDATED_AT, 0L)

  fun storeStatus(context: Context, json: String, hash: String) {
    preferences(context).edit()
      .putString(KEY_STATUS, json)
      .putString(KEY_STATUS_HASH, hash)
      .putLong(KEY_STATUS_UPDATED_AT, System.currentTimeMillis())
      .apply()
  }

  fun lastFastSyncAttemptMs(context: Context): Long =
    preferences(context).getLong(KEY_LAST_FAST_SYNC_ATTEMPT, 0L)

  fun markFastSyncAttempt(context: Context, nowMs: Long = System.currentTimeMillis()) {
    preferences(context).edit()
      .putLong(KEY_LAST_FAST_SYNC_ATTEMPT, nowMs)
      .apply()
  }

  fun isScheduleNotifyEnabled(context: Context): Boolean =
    preferences(context).getBoolean(KEY_SCHEDULE_NOTIFY, true)

  fun setScheduleNotifyEnabled(context: Context, enabled: Boolean) {
    preferences(context).edit().putBoolean(KEY_SCHEDULE_NOTIFY, enabled).apply()
  }

  fun isPowerEventNotifyEnabled(context: Context): Boolean =
    preferences(context).getBoolean(KEY_POWER_EVENT_NOTIFY, true)

  fun setPowerEventNotifyEnabled(context: Context, enabled: Boolean) {
    preferences(context).edit().putBoolean(KEY_POWER_EVENT_NOTIFY, enabled).apply()
  }

  fun isWarn15MinEnabled(context: Context): Boolean =
    preferences(context).getBoolean(KEY_WARN_15MIN, true)

  fun setWarn15MinEnabled(context: Context, enabled: Boolean) {
    preferences(context).edit().putBoolean(KEY_WARN_15MIN, enabled).apply()
  }

  fun lastRemindedTargetMs(context: Context): Long =
    preferences(context).getLong(KEY_LAST_REMINDED_TARGET, 0L)

  fun setLastRemindedTargetMs(context: Context, targetMs: Long) {
    preferences(context).edit().putLong(KEY_LAST_REMINDED_TARGET, targetMs).apply()
  }

  fun lastPowerEventKey(context: Context): String? =
    preferences(context).getString(KEY_LAST_POWER_EVENT, null)

  fun setLastPowerEventKey(context: Context, key: String) {
    preferences(context).edit().putString(KEY_LAST_POWER_EVENT, key).apply()
  }

  fun todayFingerprint(context: Context, queue: String): String? =
    preferences(context).getString("fp_today_$queue", null)

  fun tomorrowFingerprint(context: Context, queue: String): String? =
    preferences(context).getString("fp_tomorrow_$queue", null)

  fun tomorrowPublished(context: Context, queue: String): Boolean =
    preferences(context).getBoolean("pub_tomorrow_$queue", false)

  fun storeQueueDayFingerprints(
    context: Context,
    queue: String,
    todayFp: String?,
    tomorrowFp: String?,
    tomorrowPublished: Boolean
  ) {
    preferences(context).edit().apply {
      if (todayFp == null) remove("fp_today_$queue") else putString("fp_today_$queue", todayFp)
      if (tomorrowFp == null) remove("fp_tomorrow_$queue") else putString("fp_tomorrow_$queue", tomorrowFp)
      putBoolean("pub_tomorrow_$queue", tomorrowPublished)
    }.apply()
  }

  fun lastNotifiedTomorrowKey(context: Context): String? =
    preferences(context).getString(KEY_LAST_TOMORROW_NOTIFY, null)

  fun setLastNotifiedTomorrowKey(context: Context, key: String) {
    preferences(context).edit().putString(KEY_LAST_TOMORROW_NOTIFY, key).apply()
  }

  fun lastNotifiedChangeHash(context: Context): String? =
    preferences(context).getString(KEY_LAST_CHANGE_NOTIFY, null)

  fun setLastNotifiedChangeHash(context: Context, hash: String) {
    preferences(context).edit().putString(KEY_LAST_CHANGE_NOTIFY, hash).apply()
  }
}
