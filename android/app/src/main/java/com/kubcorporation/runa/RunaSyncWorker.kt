package com.kubcorporation.runa

import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class RunaSyncWorker(
  appContext: Context,
  params: WorkerParameters
) : CoroutineWorker(appContext, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    try {
      val connection = (URL(applicationContext.getString(R.string.status_url))
        .openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 20_000
        requestMethod = "GET"
        setRequestProperty("Accept", "application/json")
        setRequestProperty("Cache-Control", "no-cache")
      }
      val json = try {
        val httpStatus = connection.responseCode
        if (httpStatus !in 200..299) {
          throw IllegalStateException("Status endpoint returned HTTP $httpStatus")
        }
        connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
      } finally {
        connection.disconnect()
      }
      val graphPayload = scheduleGraphPayload(json)
      val hash = MessageDigest.getInstance("SHA-256")
        .digest(graphPayload.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }
      val previousHash = RunaPrefs.statusHash(applicationContext)
      RunaPrefs.storeStatus(applicationContext, json, hash)

      val manual = inputData.getBoolean("manual", false)
      if (!manual && previousHash != null && previousHash != hash) {
        val queue = RunaPrefs.selectedQueue(applicationContext)
        RunaNotifications.showScheduleChanged(applicationContext, queue)
      }
      if (!manual) {
        RunaNotifications.showStatus(
          applicationContext,
          RunaPrefs.selectedQueue(applicationContext)
        )
      }

      applicationContext.sendBroadcast(
        Intent(MainActivity.STATUS_UPDATED_ACTION).setPackage(applicationContext.packageName)
      )
      Result.success()
    } catch (error: Exception) {
      Log.e(TAG, "Schedule refresh failed", error)
      Result.retry()
    }
  }

  private fun scheduleGraphPayload(json: String): String {
    return try {
      val root = JSONObject(json)
      val snapshot = JSONObject()
      snapshot.put("date", root.optString("date"))
      snapshot.put("sourceStatus", root.optString("sourceStatus"))
      val queues = root.optJSONObject("queues")
      val queueSnapshot = JSONObject()
      if (queues != null) {
        val names = queues.keys()
        while (names.hasNext()) {
          val queue = names.next()
          val record = queues.optJSONObject(queue) ?: continue
          val relevant = JSONObject()
          relevant.put("isLightOn", record.opt("isLightOn"))
          relevant.put("currentPeriod", record.optJSONObject("currentPeriod") ?: JSONObject.NULL)
          relevant.put("nextChangeAt", record.optString("nextChangeAt"))
          relevant.put("timeline", record.optJSONArray("timeline") ?: org.json.JSONArray())
          relevant.put("outages", record.optJSONArray("outages") ?: org.json.JSONArray())
          queueSnapshot.put(queue, relevant)
        }
      }
      snapshot.put("queues", queueSnapshot)
      snapshot.toString()
    } catch (_: Exception) {
      json
    }
  }

  companion object {
    private const val TAG = "RunaSyncWorker"
    private const val PERIODIC_NAME = "runa_hourly_schedule_sync"
    private const val MANUAL_NAME = "runa_manual_schedule_sync"
    private const val INITIAL_NAME = "runa_initial_schedule_sync"

    fun ensureScheduled(context: Context) {
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()
      val request = PeriodicWorkRequestBuilder<RunaSyncWorker>(1, TimeUnit.HOURS)
        .setConstraints(constraints)
        .build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(
        PERIODIC_NAME,
        ExistingPeriodicWorkPolicy.UPDATE,
        request
      )
    }

    fun enqueueRefresh(context: Context) {
      val request = OneTimeWorkRequestBuilder<RunaSyncWorker>()
        .setInputData(workDataOf("manual" to true))
        .setConstraints(
          Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        )
        .build()
      WorkManager.getInstance(context).enqueueUniqueWork(
        MANUAL_NAME,
        ExistingWorkPolicy.REPLACE,
        request
      )
    }

    fun enqueueInitialRefresh(context: Context) {
      val request = OneTimeWorkRequestBuilder<RunaSyncWorker>()
        .setConstraints(
          Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        )
        .build()
      WorkManager.getInstance(context).enqueueUniqueWork(
        INITIAL_NAME,
        ExistingWorkPolicy.KEEP,
        request
      )
    }
  }
}
