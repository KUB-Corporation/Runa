package com.kubcorporation.runa

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RunaReminderReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_REMINDER = "com.kubcorporation.runa.REMINDER"
    const val EXTRA_START_LABEL = "start_label"
    const val EXTRA_END_LABEL = "end_label"
    const val EXTRA_TARGET_MS = "target_ms"
  }

  override fun onReceive(context: Context, intent: Intent) {
    val queue = RunaPrefs.selectedQueue(context)
    if (!queue.isNullOrBlank() && RunaPrefs.isWarn15MinEnabled(context)) {
      val targetMs = intent.getLongExtra(EXTRA_TARGET_MS, 0L)
      val json = RunaPrefs.scheduleJson(context)
      val live = RunaTimelineModel.computeLiveState(json, queue)
      val liveTarget = live.nextOutageEpochMs
      val stillValid = targetMs > 0L &&
        liveTarget != null &&
        kotlin.math.abs(liveTarget - targetMs) <= 120_000L &&
        liveTarget > System.currentTimeMillis()

      if (stillValid && RunaPrefs.lastRemindedTargetMs(context) != targetMs) {
        val startLabel = live.nextOutageStartLabel ?: intent.getStringExtra(EXTRA_START_LABEL)
        val endLabel = live.nextOutageEndLabel ?: intent.getStringExtra(EXTRA_END_LABEL)
        if (!startLabel.isNullOrBlank() && !endLabel.isNullOrBlank()) {
          RunaNotifications.showReminder(context, queue, startLabel, endLabel)
          RunaPrefs.setLastRemindedTargetMs(context, targetMs)
        }
      }
    }
    RunaAlarmScheduler.scheduleNext(context)
  }
}
