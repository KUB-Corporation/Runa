package ua.khm.svitlo

import android.Manifest
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "SvitloNativePlugin",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class SvitloNativePlugin : Plugin() {
    override fun load() {
        super.load()
        SvitloSyncWorker.ensureScheduled(context)
    }

    @PluginMethod
    fun setSelectedQueue(call: PluginCall) {
        val queue = call.getString("queue")
        if (queue != null && !QUEUE_PATTERN.matches(queue)) {
            call.reject("queue must be in the form 1.1 through 6.2.")
            return
        }
        try {
            SvitloPrefs.setSelectedQueue(context, queue)
        } catch (error: IllegalArgumentException) {
            call.reject(error.message)
            return
        }
        SvitloSyncWorker.ensureScheduled(context)
        refreshNativeSurfaces()
        call.resolve()
    }

    @PluginMethod
    fun syncSchedule(call: PluginCall) {
        val schedule = call.getObject("schedule")
        if (schedule == null) {
            call.reject("schedule must be a JSON object.")
            return
        }
        val fetchedAt = (call.data.opt("fetchedAt") as? Number)?.toLong()
            ?: System.currentTimeMillis()
        val changes = try {
            SvitloPrefs.storeStatus(context, schedule.toString(), fetchedAt)
        } catch (error: IllegalArgumentException) {
            call.reject("Schedule data is invalid.", error)
            return
        }
        refreshNativeSurfaces()
        changes.forEach { SvitloNotificationHelper.showScheduleUpdate(context, it) }
        call.resolve(JSObject().put("updatedAt", fetchedAt))
    }

    @PluginMethod
    fun getCachedSchedule(call: PluginCall) {
        val result = JSObject().apply {
            put("scheduleJson", SvitloPrefs.scheduleJson(context))
            put("updatedAt", SvitloPrefs.scheduleUpdatedAt(context))
        }
        call.resolve(result)
    }

    @PluginMethod
    fun getNotificationSettings(call: PluginCall) {
        call.resolve(currentSettingsObject())
    }

    @PluginMethod
    fun setNotificationSettings(call: PluginCall) {
        val statusEnabled = call.getBoolean("statusNotificationEnabled")
            ?: SvitloPrefs.isStatusNotificationEnabled(context)
        val reminderMinutes = (call.data.opt("reminderMinutes") as? Number)?.toInt()
            ?: SvitloPrefs.reminderMinutes(context)
        if (reminderMinutes !in ALLOWED_REMINDER_MINUTES) {
            call.reject("reminderMinutes must be one of 0, 15, 30, or 60.")
            return
        }
        val quietNightEnabled = call.getBoolean("quietNightEnabled")
            ?: SvitloPrefs.isQuietNightEnabled(context)

        SvitloPrefs.setStatusNotificationEnabled(context, statusEnabled)
        SvitloPrefs.setReminderMinutes(context, reminderMinutes)
        SvitloPrefs.setQuietNightEnabled(context, quietNightEnabled)

        if (reminderMinutes <= 0) {
            SvitloNativeSurfaces.cancelReminder(context)
        }

        val wantsNotifications = statusEnabled || reminderMinutes > 0
        if (
            wantsNotifications
            && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionResult")
            return
        }

        refreshNativeSurfaces()
        call.resolve(currentSettingsObject())
    }

    @PluginMethod
    fun setNotificationsEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        SvitloPrefs.setStatusNotificationEnabled(context, enabled)
        val reminderMinutes = if (enabled) {
            SvitloPrefs.reminderMinutes(context).takeIf { it > 0 } ?: 15
        } else {
            0
        }
        SvitloPrefs.setReminderMinutes(context, reminderMinutes)
        if (!enabled) {
            SvitloNativeSurfaces.cancelReminder(context)
            refreshNativeSurfaces()
            call.resolve(currentSettingsObject())
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionResult")
            return
        }
        refreshNativeSurfaces()
        call.resolve(currentSettingsObject())
    }

    @PermissionCallback
    private fun notificationsPermissionResult(call: PluginCall) {
        if (getPermissionState("notifications") != PermissionState.GRANTED) {
            SvitloPrefs.setStatusNotificationEnabled(context, false)
            SvitloPrefs.setReminderMinutes(context, 0)
            SvitloNativeSurfaces.cancelReminder(context)
            refreshNativeSurfaces()
            call.reject("Notification permission was not granted.")
            return
        }
        refreshNativeSurfaces()
        call.resolve(currentSettingsObject())
    }

    private fun currentSettingsObject(): JSObject = JSObject().apply {
        put("statusNotificationEnabled", SvitloPrefs.isStatusNotificationEnabled(context))
        put("reminderMinutes", SvitloPrefs.reminderMinutes(context))
        put("quietNightEnabled", SvitloPrefs.isQuietNightEnabled(context))
    }

    private fun refreshNativeSurfaces() {
        SvitloNativeSurfaces.refresh(context)
    }

    companion object {
        private val QUEUE_PATTERN = Regex("[1-6]\\.[1-2]")
        private val ALLOWED_REMINDER_MINUTES = setOf(0, 15, 30, 60)
    }
}
