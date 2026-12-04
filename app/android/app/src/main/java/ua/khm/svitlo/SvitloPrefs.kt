package ua.khm.svitlo

import android.content.Context
import java.util.Calendar
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal enum class SvitloScheduleChangeType {
    SHIFTED,
    OUTAGES_UPDATED,
    TOMORROW_PUBLISHED
}

internal data class SvitloScheduleChange(
    val queue: String,
    val type: SvitloScheduleChangeType,
    val nextChangeAt: String? = null
) {
    val notificationText: String
        get() = when (type) {
            SvitloScheduleChangeType.SHIFTED ->
                "Графік черги $queue зміщено, світло очікується о ${nextChangeAt ?: "—"}"
            SvitloScheduleChangeType.OUTAGES_UPDATED ->
                "Оновлено графік відключень для черги $queue на сьогодні"
            SvitloScheduleChangeType.TOMORROW_PUBLISHED ->
                "З'явився графік відключень на завтра для черги $queue"
        }
}

internal object SvitloPrefs {
    private const val PREFERENCES = "svitlo_native"
    private const val KEY_QUEUE = "selected_queue"
    private const val KEY_SCHEDULE = "schedule_json"
    private const val KEY_SCHEDULE_UPDATED_AT = "schedule_updated_at"
    private const val KEY_NOTIFICATIONS_ENABLED = "notifications_enabled"
    private const val KEY_STATUS_NOTIFICATION_ENABLED = "status_notification_enabled"
    private const val KEY_REMINDER_MINUTES = "reminder_minutes"
    private const val KEY_QUIET_NIGHT_ENABLED = "quiet_night_enabled"
    private const val KEY_LAST_REMINDED_KEY = "last_reminded_outage_key"
    private val ALLOWED_REMINDER_MINUTES = setOf(0, 15, 30, 60)
    private val queuePattern = Regex("[1-6]\\.[1-2]")

    private fun preferences(context: Context) =
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    fun selectedQueue(context: Context): String? =
        preferences(context).getString(KEY_QUEUE, null)

    fun scheduleJson(context: Context): String? =
        preferences(context).getString(KEY_SCHEDULE, null)

    fun scheduleUpdatedAt(context: Context): Long =
        preferences(context).getLong(KEY_SCHEDULE_UPDATED_AT, 0L)

    fun setSelectedQueue(context: Context, queue: String?) {
        require(queue == null || queuePattern.matches(queue)) {
            "queue must be in the form 1.1 through 6.2."
        }
        preferences(context).edit().apply {
            if (queue == null) remove(KEY_QUEUE) else putString(KEY_QUEUE, queue)
        }.apply()
    }

    fun isStatusNotificationEnabled(context: Context): Boolean =
        preferences(context).getBoolean(KEY_STATUS_NOTIFICATION_ENABLED, true)

    fun setStatusNotificationEnabled(context: Context, enabled: Boolean) {
        preferences(context).edit()
            .putBoolean(KEY_STATUS_NOTIFICATION_ENABLED, enabled)
            .apply()
    }

    fun reminderMinutes(context: Context): Int {
        val prefs = preferences(context)
        if (prefs.contains(KEY_REMINDER_MINUTES)) {
            val stored = prefs.getInt(KEY_REMINDER_MINUTES, 15)
            return if (stored in ALLOWED_REMINDER_MINUTES) stored else 15
        }
        if (prefs.contains(KEY_NOTIFICATIONS_ENABLED) && !prefs.getBoolean(KEY_NOTIFICATIONS_ENABLED, true)) {
            return 0
        }
        return 15
    }

    fun setReminderMinutes(context: Context, minutes: Int) {
        val normalized = if (minutes in ALLOWED_REMINDER_MINUTES) minutes else 15
        preferences(context).edit()
            .putInt(KEY_REMINDER_MINUTES, normalized)
            .putBoolean(KEY_NOTIFICATIONS_ENABLED, normalized > 0)
            .apply()
    }

    fun isQuietNightEnabled(context: Context): Boolean =
        preferences(context).getBoolean(KEY_QUIET_NIGHT_ENABLED, false)

    fun setQuietNightEnabled(context: Context, enabled: Boolean) {
        preferences(context).edit()
            .putBoolean(KEY_QUIET_NIGHT_ENABLED, enabled)
            .apply()
    }

    fun isQuietNightActive(
        context: Context,
        nowMillis: Long = System.currentTimeMillis()
    ): Boolean {
        if (!isQuietNightEnabled(context)) return false
        val localNow = Calendar.getInstance().apply {
            timeInMillis = nowMillis
        }
        val hour = localNow.get(Calendar.HOUR_OF_DAY)
        return hour >= 23 || hour < 7
    }

    fun lastRemindedKey(context: Context): String? =
        preferences(context).getString(KEY_LAST_REMINDED_KEY, null)

    fun setLastRemindedKey(context: Context, key: String?) {
        preferences(context).edit().apply {
            if (key == null) remove(KEY_LAST_REMINDED_KEY) else putString(KEY_LAST_REMINDED_KEY, key)
        }.apply()
    }

    private data class QueueScheduleSnapshot(
        val shifted: Boolean,
        val shiftDetectedAt: String?,
        val nextChangeAt: String?,
        val outages: List<String>,
        val hasSchedule: Boolean
    )

    @Synchronized
    fun storeStatus(
        context: Context,
        json: String,
        updatedAtMillis: Long = System.currentTimeMillis()
    ): List<SvitloScheduleChange> {
        val root = try {
            JSONObject(json)
        } catch (error: JSONException) {
            throw IllegalArgumentException("Status response is not valid JSON.", error)
        }

        val prefs = preferences(context)
        val queue = prefs.getString(KEY_QUEUE, null)
        val selectedQueue = queue?.takeIf { queuePattern.matches(it) }
        val now = Calendar.getInstance(TimeZone.getTimeZone(KYIV_TIME_ZONE))
        val today = dateString(now)
        val previousJson = selectedQueue?.let { prefs.getString("schedule_snapshot_$it", null) }
        val previousRoot = previousJson?.let {
            try {
                JSONObject(it)
            } catch (error: IllegalArgumentException) {
                android.util.Log.w(TAG, "Saved status snapshot is invalid.", error)
                null
            } catch (error: JSONException) {
                android.util.Log.w(TAG, "Saved status snapshot is invalid.", error)
                null
            }
        }
        val currentRecord = findDayRecord(root, today)
        val previousRecord = findDayRecord(previousRoot, today)
        val currentQueue = selectedQueue?.let { queueSnapshot(queueValue(currentRecord, it)) }
        val previousQueue = selectedQueue?.let { queueSnapshot(queueValue(previousRecord, it)) }
        val currentTomorrow = selectedQueue?.let {
            queueSnapshot(queueValue(root.optJSONObject("tomorrow"), it))
        }
        val sourceStatus = currentRecord?.optString("sourceStatus")
            ?.takeIf { it.isNotBlank() }
            ?: root.optString("sourceStatus")
        val changes = mutableListOf<SvitloScheduleChange>()

        if (
            previousRoot != null
            && (sourceStatus == "live" || sourceStatus == "no_outages")
            && selectedQueue != null
        ) {
            val currentQueueSnapshot = currentQueue
            val previousQueueSnapshot = previousQueue
            if (
                currentQueueSnapshot != null
                && previousQueueSnapshot != null
                && currentQueueSnapshot.shifted
                && currentQueueSnapshot.shiftDetectedAt != null
                && currentQueueSnapshot.shiftDetectedAt != previousQueueSnapshot.shiftDetectedAt
            ) {
                changes += SvitloScheduleChange(
                    selectedQueue,
                    SvitloScheduleChangeType.SHIFTED,
                    currentQueueSnapshot.nextChangeAt
                )
            }
            if (
                currentQueueSnapshot != null
                && previousQueueSnapshot != null
                && currentQueueSnapshot.outages != previousQueueSnapshot.outages
            ) {
                changes += SvitloScheduleChange(
                    selectedQueue,
                    SvitloScheduleChangeType.OUTAGES_UPDATED
                )
            }
            if (
                currentTomorrow?.hasSchedule == true
                && previousRoot.has("tomorrow")
                && previousRoot.opt("tomorrow") === JSONObject.NULL
            ) {
                changes += SvitloScheduleChange(
                    selectedQueue,
                    SvitloScheduleChangeType.TOMORROW_PUBLISHED
                )
            }
        }

        val editor = prefs.edit()
            .putString(KEY_SCHEDULE, json)
            .putLong(KEY_SCHEDULE_UPDATED_AT, updatedAtMillis)
        if (selectedQueue != null && currentQueue != null) {
            editor.putString("schedule_snapshot_$selectedQueue", json)
        }
        editor.apply()
        return changes
    }

    fun timelineModel(context: Context): SvitloTimelineModel? =
        SvitloTimelineModel.parse(scheduleJson(context), selectedQueue(context))

    private fun findDayRecord(root: JSONObject?, date: String): JSONObject? {
        if (root == null) return null
        root.optJSONObject(date)?.let { return it }
        for (key in listOf("today", "yesterday", "tomorrow")) {
            val record = root.optJSONObject(key)
            if (record?.optString("date") == date) return record
        }
        if (root.optString("date") == date) return root
        return when (val days = root.opt("days")) {
            is JSONObject -> days.optJSONObject(date)
            is JSONArray -> (0 until days.length())
                .asSequence()
                .mapNotNull { days.optJSONObject(it) }
                .firstOrNull { it.optString("date") == date }
            else -> null
        }
    }

    private fun queueValue(record: JSONObject?, queue: String): Any? {
        val queues = record?.optJSONObject("queues")
        return queues?.opt(queue)?.takeUnless { it === JSONObject.NULL }
            ?: record?.opt(queue)?.takeUnless { it === JSONObject.NULL }
    }

    private fun queueSnapshot(value: Any?): QueueScheduleSnapshot? {
        val record = value as? JSONObject
        val timeline = when (value) {
            is JSONArray -> value
            is JSONObject -> record?.optJSONArray("timeline")
                ?: record?.optJSONArray("intervals")
                ?: record?.optJSONArray("today")
            else -> null
        }
        val explicitOutages = record?.optJSONArray("outages")
        val outages = normalizedRanges(
            explicitOutages ?: timeline,
            onlyOutages = explicitOutages == null
        )
        val nextChangeAt = record?.let { nullableString(it, "nextChangeAt") }
        return QueueScheduleSnapshot(
            shifted = record?.optBoolean("shifted", false) ?: false,
            shiftDetectedAt = record?.let { nullableString(it, "shiftDetectedAt") },
            nextChangeAt = nextChangeAt,
            outages = outages,
            hasSchedule = (timeline?.length() ?: 0) > 0
                || (explicitOutages?.length() ?: 0) > 0
        )
    }

    private fun normalizedRanges(array: JSONArray?, onlyOutages: Boolean): List<String> {
        if (array == null) return emptyList()
        return (0 until array.length())
            .mapNotNull { array.optJSONObject(it) }
            .filter { interval ->
                !onlyOutages
                    || interval.opt("on") == false
                    || interval.optString("state").contains("off", ignoreCase = true)
                    || interval.optString("status").contains("off", ignoreCase = true)
                    || interval.optString("state").contains("possible", ignoreCase = true)
                    || interval.optString("status").contains("possible", ignoreCase = true)
            }
            .mapNotNull { interval ->
                val startText = timeValue(
                    interval.opt("from")?.takeUnless { it === JSONObject.NULL }
                        ?: interval.opt("start")?.takeUnless { it === JSONObject.NULL }
                        ?: interval.opt("fromMin"),
                    isEnd = false
                ) ?: return@mapNotNull null
                val endText = timeValue(
                    interval.opt("to")?.takeUnless { it === JSONObject.NULL }
                        ?: interval.opt("end")?.takeUnless { it === JSONObject.NULL }
                        ?: interval.opt("toMin"),
                    isEnd = true
                ) ?: return@mapNotNull null
                val start = minuteValue(startText) ?: return@mapNotNull null
                val end = minuteValue(endText, isEnd = true) ?: return@mapNotNull null
                if (start >= end) null else start to "$startText–$endText"
            }
            .sortedBy { it.first }
            .map { it.second }
    }

    private fun timeValue(value: Any?, isEnd: Boolean): String? = when (value) {
        is String -> value.takeIf { minuteValue(it, isEnd) != null }
        is Number -> {
            val minute = value.toInt()
            if (minute !in 0..1440) null
            else if (minute == 1440) "24:00"
            else "%02d:%02d".format(minute / 60, minute % 60)
        }
        else -> null
    }

    private fun minuteValue(value: String, isEnd: Boolean = false): Int? {
        if (isEnd && value == "00:00") return 1440
        if (value == "24:00") return if (isEnd) 1440 else null
        val parts = value.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null
        return hour * 60 + minute
    }

    private fun nullableString(record: JSONObject, key: String): String? =
        record.opt(key)
            ?.takeUnless { it === JSONObject.NULL }
            ?.toString()
            ?.takeIf { it.isNotBlank() && it != "null" }

    private fun dateString(calendar: Calendar): String = "%04d-%02d-%02d".format(
        calendar.get(Calendar.YEAR),
        calendar.get(Calendar.MONTH) + 1,
        calendar.get(Calendar.DAY_OF_MONTH)
    )

    private const val KYIV_TIME_ZONE = "Europe/Kyiv"
    private const val TAG = "SvitloPrefs"
}
