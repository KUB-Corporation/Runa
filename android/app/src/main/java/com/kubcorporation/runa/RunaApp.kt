package com.kubcorporation.runa

import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build

class RunaApp : Application() {
  private val unlockReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == Intent.ACTION_USER_PRESENT) {
        RunaSyncWorker.enqueueFastRefresh(context)
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    val filter = IntentFilter(Intent.ACTION_USER_PRESENT)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(unlockReceiver, filter, Context.RECEIVER_EXPORTED)
    } else {
      registerReceiver(unlockReceiver, filter)
    }
  }
}
