package com.kubcorporation.runa

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RunaScheduleBoundaryReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_BOUNDARY = "com.kubcorporation.runa.SCHEDULE_BOUNDARY"
    const val ACTION_STATUS_TICK = "com.kubcorporation.runa.STATUS_TICK"
    const val EXTRA_PREV_STATUS = "prev_status"
    const val EXTRA_EXPECTED_DATE = "expected_date"
  }

  override fun onReceive(context: Context, intent: Intent) {
    val queue = RunaPrefs.selectedQueue(context)
    val json = RunaPrefs.scheduleJson(context)

    if (
      intent.action == ACTION_BOUNDARY &&
      !queue.isNullOrBlank() &&
      RunaPrefs.isPowerEventNotifyEnabled(context)
    ) {
      val nowCal = RunaTimelineModel.kyivCalendar()
      val todayDate = RunaTimelineModel.formatKyivDate(nowCal)
      val expectedDate = intent.getStringExtra(EXTRA_EXPECTED_DATE)
      val prevStatus = intent.getStringExtra(EXTRA_PREV_STATUS)
      val live = RunaTimelineModel.computeLiveState(json, queue, nowCal.timeInMillis)

      if (live.hasSchedule && (expectedDate == null || expectedDate == todayDate)) {
        val prevWasOn = prevStatus == RunaTimelineModel.SlotStatus.ON.name
        val prevWasOff = prevStatus == RunaTimelineModel.SlotStatus.OFF.name ||
          prevStatus == RunaTimelineModel.SlotStatus.POSSIBLE.name

        val isNowOff = live.status == RunaTimelineModel.SlotStatus.OFF ||
          live.status == RunaTimelineModel.SlotStatus.POSSIBLE
        val isNowOn = live.status == RunaTimelineModel.SlotStatus.ON

        val eventType = when {
          prevWasOn && isNowOff -> "OFF"
          prevWasOff && isNowOn -> "ON"
          else -> null
        }

        if (eventType != null) {
          val dedupKey = "${todayDate}_${live.currentStart}_$eventType"
          if (dedupKey != RunaPrefs.lastPowerEventKey(context)) {
            RunaPrefs.setLastPowerEventKey(context, dedupKey)
            if (eventType == "OFF") {
              val body = if (!live.nextChangeLabel.isNullOrBlank()) {
                "Очікуване ввімкнення о ${live.nextChangeLabel}"
              } else {
                "Час ввімкнення уточнюється"
              }
              RunaNotifications.showPowerStateEvent(context, queue, isOff = true, body = body)
            } else {
              val body = if (!live.nextChangeLabel.isNullOrBlank()) {
                "Наступне вимкнення о ${live.nextChangeLabel}"
              } else {
                "До кінця доби без відключень"
              }
              RunaNotifications.showPowerStateEvent(context, queue, isOff = false, body = body)
            }
          }
        }
      }
    }

    RunaNotifications.showStatus(context, queue)
    RunaAlarmScheduler.scheduleNext(context)
    context.sendBroadcast(
      Intent(MainActivity.STATUS_UPDATED_ACTION).setPackage(context.packageName)
    )
  }
}
