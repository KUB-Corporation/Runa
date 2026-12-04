package com.kubcorporation.runa

import android.content.Context

object RunaPrefs {
  private const val PREFERENCES = "runa_native"
  private const val KEY_QUEUE = "selected_queue"
  private const val KEY_STATUS = "status_json"
  private const val KEY_STATUS_HASH = "status_hash"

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

  fun storeStatus(context: Context, json: String, hash: String) {
    preferences(context).edit()
      .putString(KEY_STATUS, json)
      .putString(KEY_STATUS_HASH, hash)
      .putLong("status_updated_at", System.currentTimeMillis())
      .apply()
  }
}
