package ua.khm.svitlo

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

internal object SvitloNativeSurfaces {
    private const val PREFERENCES = "svitlo_native"
    private const val KEY_SUMMARY = "schedule_summary"
    private const val REMINDER_REQUEST_CODE = 1401
    private const val BOUNDARY_REQUEST_CODE = 1402
    const val EXTRA_REMINDER_MINUTES = "reminder_minutes"
    const val EXTRA_REMINDER_KEY = "reminder_key"

    fun refresh(context: Context) {
        val queue = SvitloPrefs.selectedQueue(context)
        val model = try {
            SvitloPrefs.timelineModel(context)
        } catch (error: IllegalArgumentException) {
            android.util.Log.e(TAG, "Could not read the schedule for native surfaces.", error)
            null
        }
        val summary = model?.summary ?: if (queue == null) "Оберіть чергу" else "Немає даних"
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SUMMARY, summary)
            .apply()

        SvitloNotificationHelper.showStatus(context, queue, model)
        refreshReminder(context, model?.nextOutageAtMillis)
        refreshAtBoundary(context, model?.currentIntervalEndsAtMillis)
    }

    fun cancelReminder(context: Context) {
        alarmManager(context).cancel(reminderPendingIntent(context))
        SvitloNotifications.cancelReminder(context)
    }

    private fun refreshAtBoundary(context: Context, boundaryAtMillis: Long?) {
        val alarmManager = alarmManager(context)
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            BOUNDARY_REQUEST_CODE,
            Intent(context, SvitloScheduleBoundaryReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        alarmManager.cancel(pendingIntent)
        if (boundaryAtMillis == null || boundaryAtMillis <= System.currentTimeMillis()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, boundaryAtMillis, pendingIntent)
        } else {
            alarmManager.set(AlarmManager.RTC_WAKEUP, boundaryAtMillis, pendingIntent)
        }
    }

    private fun refreshReminder(context: Context, nextOutageAtMillis: Long?) {
        val alarmManager = alarmManager(context)
        alarmManager.cancel(reminderPendingIntent(context))
        val reminderMinutes = SvitloPrefs.reminderMinutes(context)
        val now = System.currentTimeMillis()
        if (reminderMinutes <= 0 || nextOutageAtMillis == null || nextOutageAtMillis <= now) {
            return
        }

        val reminderKey = "$nextOutageAtMillis:$reminderMinutes"
        if (SvitloPrefs.lastRemindedKey(context) == reminderKey) {
            return
        }

        val leadMillis = reminderMinutes * 60_000L
        val triggerAt = maxOf(now + 1_000L, nextOutageAtMillis - leadMillis)
        val pendingIntent = reminderPendingIntent(context, reminderMinutes, reminderKey)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
        } else {
            alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
        }
    }

    private fun alarmManager(context: Context) =
        context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private fun reminderPendingIntent(
        context: Context,
        reminderMinutes: Int = SvitloPrefs.reminderMinutes(context),
        reminderKey: String? = null
    ): PendingIntent {
        val intent = Intent(context, SvitloReminderReceiver::class.java).apply {
            putExtra(EXTRA_REMINDER_MINUTES, reminderMinutes)
            if (reminderKey != null) putExtra(EXTRA_REMINDER_KEY, reminderKey)
        }
        return PendingIntent.getBroadcast(
            context,
            REMINDER_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private const val TAG = "SvitloNativeSurfaces"
}
