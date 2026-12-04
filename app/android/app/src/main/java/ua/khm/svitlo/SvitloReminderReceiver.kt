package ua.khm.svitlo

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class SvitloReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val reminderMinutes = SvitloPrefs.reminderMinutes(context)
        if (reminderMinutes <= 0) return

        val reminderKey = intent.getStringExtra(SvitloNativeSurfaces.EXTRA_REMINDER_KEY)
        if (reminderKey != null && SvitloPrefs.lastRemindedKey(context) == reminderKey) return
        if (reminderKey != null) {
            SvitloPrefs.setLastRemindedKey(context, reminderKey)
        }

        if (SvitloPrefs.isQuietNightActive(context)) return

        val queue = SvitloPrefs.selectedQueue(context) ?: return
        val preferences = context.getSharedPreferences("svitlo_native", Context.MODE_PRIVATE)
        val summary = preferences.getString("schedule_summary", "Немає даних") ?: "Немає даних"
        SvitloNotifications.showReminder(context, queue, summary, reminderMinutes)
    }
}
