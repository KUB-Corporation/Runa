package com.kubcorporation.runa

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RunaBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED -> {
        val queue = RunaPrefs.selectedQueue(context)
        RunaNotifications.showStatus(context, queue)
        RunaAlarmScheduler.scheduleNext(context)
        RunaSyncWorker.ensureScheduled(context)
        RunaSyncWorker.enqueueInitialRefresh(context)
      }
      Intent.ACTION_USER_PRESENT -> {
        RunaSyncWorker.enqueueFastRefresh(context)
      }
    }
  }
}
