package com.kubcorporation.runa

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

internal object RunaAlarmScheduler {
  private const val BOUNDARY_REQUEST_CODE = 4101
  private const val REMINDER_REQUEST_CODE = 4102
  private const val TICK_REQUEST_CODE = 4103
  private const val REMINDER_LEAD_MS = 15 * 60_000L
  private const val STATUS_TICK_MS = 5 * 60_000L

  fun scheduleNext(context: Context) {
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val queue = RunaPrefs.selectedQueue(context)
    val json = RunaPrefs.scheduleJson(context)

    if (queue.isNullOrBlank()) {
      cancelPending(alarmManager, boundaryIntent(context, null, null))
      cancelPending(alarmManager, reminderIntent(context, null, null, 0L))
      cancelPending(alarmManager, tickIntent(context))
      return
    }

    val nowMs = System.currentTimeMillis()
    val live = RunaTimelineModel.computeLiveState(json, queue, nowMs)

    // Schedule boundary alarm 1s after interval end so the new state is active
    val boundaryTriggerAt = maxOf(nowMs + 5_000L, live.boundaryEpochMs + 1_000L)
    val prevStatusName = if (live.hasSchedule) live.status.name else null
    val expectedDate = RunaTimelineModel.formatKyivDate(RunaTimelineModel.kyivCalendar(boundaryTriggerAt))
    scheduleWakeupAlarm(
      alarmManager,
      boundaryTriggerAt,
      boundaryIntent(context, prevStatusName, expectedDate)
    )

    // Non-waking RTC refresh keeps the "ще X год Y хв" countdown fresh while device is awake
    if (live.hasSchedule && boundaryTriggerAt - nowMs > STATUS_TICK_MS + 30_000L) {
      alarmManager.set(AlarmManager.RTC, nowMs + STATUS_TICK_MS, tickIntent(context))
    } else {
      cancelPending(alarmManager, tickIntent(context))
    }

    // Schedule 15-min pre-outage reminder strictly before the next planned outage
    val nextOutageMs = live.nextOutageEpochMs
    val startLabel = live.nextOutageStartLabel
    val endLabel = live.nextOutageEndLabel
    if (
      RunaPrefs.isWarn15MinEnabled(context) &&
      nextOutageMs != null &&
      !startLabel.isNullOrBlank() &&
      !endLabel.isNullOrBlank()
    ) {
      val reminderTriggerAt = nextOutageMs - REMINDER_LEAD_MS
      if (reminderTriggerAt > nowMs && RunaPrefs.lastRemindedTargetMs(context) != nextOutageMs) {
        scheduleWakeupAlarm(
          alarmManager,
          reminderTriggerAt,
          reminderIntent(context, startLabel, endLabel, nextOutageMs)
        )
      } else {
        cancelPending(alarmManager, reminderIntent(context, null, null, 0L))
      }
    } else {
      cancelPending(alarmManager, reminderIntent(context, null, null, 0L))
    }
  }

  private fun scheduleWakeupAlarm(
    alarmManager: AlarmManager,
    triggerAtMs: Long,
    pendingIntent: PendingIntent
  ) {
    val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      alarmManager.canScheduleExactAlarms()
    } else {
      true
    }
    try {
      if (canExact) {
        alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent)
      } else {
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent)
      }
    } catch (_: SecurityException) {
      alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent)
    }
  }

  private fun cancelPending(
    alarmManager: AlarmManager,
    pendingIntent: PendingIntent
  ) {
    alarmManager.cancel(pendingIntent)
    pendingIntent.cancel()
  }

  private fun boundaryIntent(
    context: Context,
    prevStatus: String?,
    expectedDate: String?
  ): PendingIntent {
    val intent = Intent(context, RunaScheduleBoundaryReceiver::class.java).apply {
      action = RunaScheduleBoundaryReceiver.ACTION_BOUNDARY
      if (prevStatus != null) putExtra(RunaScheduleBoundaryReceiver.EXTRA_PREV_STATUS, prevStatus)
      if (expectedDate != null) putExtra(RunaScheduleBoundaryReceiver.EXTRA_EXPECTED_DATE, expectedDate)
    }
    return PendingIntent.getBroadcast(
      context,
      BOUNDARY_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun tickIntent(context: Context): PendingIntent {
    val intent = Intent(context, RunaScheduleBoundaryReceiver::class.java).apply {
      action = RunaScheduleBoundaryReceiver.ACTION_STATUS_TICK
    }
    return PendingIntent.getBroadcast(
      context,
      TICK_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun reminderIntent(
    context: Context,
    startLabel: String?,
    endLabel: String?,
    targetMs: Long
  ): PendingIntent {
    val intent = Intent(context, RunaReminderReceiver::class.java).apply {
      action = RunaReminderReceiver.ACTION_REMINDER
      if (startLabel != null) putExtra(RunaReminderReceiver.EXTRA_START_LABEL, startLabel)
      if (endLabel != null) putExtra(RunaReminderReceiver.EXTRA_END_LABEL, endLabel)
      putExtra(RunaReminderReceiver.EXTRA_TARGET_MS, targetMs)
    }
    return PendingIntent.getBroadcast(
      context,
      REMINDER_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }
}
