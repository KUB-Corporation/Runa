package com.kubcorporation.runa

import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONObject

internal object RunaTimelineModel {
  enum class SlotStatus {
    ON,
    OFF,
    POSSIBLE,
    UNKNOWN
  }

  data class Interval(
    val start: Int,
    val end: Int,
    val status: SlotStatus
  )

  data class DaySchedule(
    val date: String,
    val sourceStatus: String,
    val intervals: List<Interval>,
    val published: Boolean,
    val updatedAt: String?
  )

  data class LiveState(
    val hasSchedule: Boolean,
    val status: SlotStatus,
    val currentStart: Int,
    val currentEnd: Int,
    val nextChangeEpochMs: Long?,
    val nextChangeLabel: String?,
    val nextChangeIsOff: Boolean?,
    val nextChangeStatus: SlotStatus?,
    val nextOutageEpochMs: Long?,
    val nextOutageStartLabel: String?,
    val nextOutageEndLabel: String?,
    val boundaryEpochMs: Long,
    val elapsedMinutes: Int,
    val updatedAt: String?
  )

  private val datePattern = Regex("^\\d{4}-\\d{2}-\\d{2}$")

  fun kyivTimeZone(): TimeZone {
    val kyiv = TimeZone.getTimeZone("Europe/Kyiv")
    if (kyiv.id != "GMT") return kyiv
    return TimeZone.getTimeZone("Europe/Kiev")
  }

  fun kyivCalendar(epochMs: Long = System.currentTimeMillis()): Calendar {
    return Calendar.getInstance(kyivTimeZone(), Locale.US).apply {
      timeInMillis = epochMs
    }
  }

  fun formatKyivDate(cal: Calendar): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    fmt.timeZone = kyivTimeZone()
    return fmt.format(cal.time)
  }

  fun kyivHourOfDay(epochMs: Long = System.currentTimeMillis()): Int =
    kyivCalendar(epochMs).get(Calendar.HOUR_OF_DAY)

  fun nextKyivHourEpochMs(targetHour: Int, nowMs: Long = System.currentTimeMillis()): Long {
    val cal = kyivCalendar(nowMs).apply {
      set(Calendar.HOUR_OF_DAY, targetHour)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    if (cal.timeInMillis <= nowMs) {
      cal.add(Calendar.DAY_OF_MONTH, 1)
    }
    return cal.timeInMillis
  }

  fun currentKyivMinute(epochMs: Long = System.currentTimeMillis()): Float {
    val cal = kyivCalendar(epochMs)
    return cal.get(Calendar.HOUR_OF_DAY) * 60f +
      cal.get(Calendar.MINUTE) +
      cal.get(Calendar.SECOND) / 60f
  }

  fun formatTime(minute: Int, isEnd: Boolean = false): String {
    if (isEnd && minute == 1440) return "24:00"
    val normalized = ((minute % 1440) + 1440) % 1440
    return String.format(Locale.US, "%02d:%02d", normalized / 60, normalized % 60)
  }

  fun parseMinute(value: String?, isEnd: Boolean = false): Int? {
    if (value == null) return null
    val match = Regex("^(\\d{1,2}):(\\d{2})$").matchEntire(value.trim()) ?: return null
    val hour = match.groupValues[1].toIntOrNull() ?: return null
    val minute = match.groupValues[2].toIntOrNull() ?: return null
    if (isEnd && hour == 24 && minute == 0) return 1440
    if (hour > 23 || minute > 59) return null
    return hour * 60 + minute
  }

  fun parseStatus(item: JSONObject): SlotStatus {
    val rawState = sequenceOf(
      item.optString("state", ""),
      item.optString("status", "")
    ).firstOrNull { it.isNotBlank() }?.trim()?.lowercase(Locale.US)

    if (rawState != null) {
      return when (rawState) {
        "on", "light", "true", "yes", "є" -> SlotStatus.ON
        "off", "dark", "false", "no", "немає" -> SlotStatus.OFF
        "possible", "maybe", "probable", "можливе", "можливе відключення" -> SlotStatus.POSSIBLE
        else -> SlotStatus.UNKNOWN
      }
    }
    if (item.has("on") && !item.isNull("on")) {
      return if (item.optBoolean("on", true)) SlotStatus.ON else SlotStatus.OFF
    }
    return SlotStatus.UNKNOWN
  }

  fun normalizeIntervals(
    rawIntervals: JSONArray?,
    outages: JSONArray? = null,
    sourceStatus: String = ""
  ): List<Interval> {
    val parsed = mutableListOf<Interval>()

    if (rawIntervals != null && rawIntervals.length() > 0) {
      for (i in 0 until rawIntervals.length()) {
        val item = rawIntervals.optJSONObject(i) ?: continue
        val startStr = item.optString("from", item.optString("start", ""))
        val endStr = item.optString("to", item.optString("end", ""))
        val start = parseMinute(startStr, false) ?: continue
        var end = parseMinute(endStr, true) ?: continue
        if (end == 0 && start > 0) end = 1440
        if (start < 0 || end > 1440 || start >= end) continue
        parsed.add(Interval(start, end, parseStatus(item)))
      }
    } else if (outages != null) {
      val outageSlots = mutableListOf<Pair<Int, Int>>()
      for (i in 0 until outages.length()) {
        val item = outages.optJSONObject(i) ?: continue
        val start = parseMinute(item.optString("from", item.optString("start", "")), false) ?: continue
        var end = parseMinute(item.optString("to", item.optString("end", "")), true) ?: continue
        if (end == 0 && start > 0) end = 1440
        if (start >= 0 && end <= 1440 && end > start) {
          outageSlots.add(start to end)
        }
      }
      outageSlots.sortBy { it.first }
      var cursor = 0
      for ((oStart, oEnd) in outageSlots) {
        val clampedStart = maxOf(oStart, cursor)
        if (clampedStart > cursor) {
          parsed.add(Interval(cursor, clampedStart, SlotStatus.ON))
        }
        if (oEnd > clampedStart) {
          parsed.add(Interval(clampedStart, oEnd, SlotStatus.OFF))
          cursor = oEnd
        }
      }
      if (cursor < 1440) {
        parsed.add(Interval(cursor, 1440, SlotStatus.ON))
      }
    }

    if (parsed.isEmpty() && sourceStatus == "no_outages") {
      return listOf(Interval(0, 1440, SlotStatus.ON))
    }

    parsed.sortWith(compareBy<Interval> { it.start }.thenBy { it.end })
    val merged = mutableListOf<Interval>()
    for (item in parsed) {
      val prev = merged.lastOrNull()
      if (prev == null) {
        merged.add(item)
      } else if (item.start <= prev.end && prev.status == item.status) {
        merged[merged.lastIndex] = prev.copy(end = maxOf(prev.end, item.end))
      } else {
        val clampedStart = maxOf(item.start, prev.end)
        if (clampedStart < item.end) {
          merged.add(item.copy(start = clampedStart))
        }
      }
    }
    return merged
  }

  private fun collectDayRecords(root: JSONObject): Map<String, JSONObject> {
    val map = linkedMapOf<String, JSONObject>()

    fun putRecord(obj: JSONObject?, fallbackDate: String?) {
      if (obj == null) return
      val d = obj.optString("date", "").ifBlank { fallbackDate.orEmpty() }
      if (!datePattern.matches(d)) return
      val copy = JSONObject(obj.toString())
      copy.put("date", d)
      if (!copy.has("updatedAt") && root.has("updatedAt")) {
        copy.put("updatedAt", root.optString("updatedAt", ""))
      }
      val hasQueues = (copy.optJSONObject("queues")?.length() ?: 0) > 0
      if (!copy.has("sourceStatus") && (obj === root || hasQueues) && root.has("sourceStatus")) {
        copy.put("sourceStatus", root.optString("sourceStatus", ""))
      }
      map[d] = copy
    }

    val rootDate = root.optString("date", "")
    putRecord(root, rootDate)

    val baseDate = if (datePattern.matches(rootDate)) rootDate else formatKyivDate(kyivCalendar())
    val dayOffsets = mapOf("yesterday" to -1, "today" to 0, "tomorrow" to 1)
    for ((key, offset) in dayOffsets) {
      val sub = root.optJSONObject(key) ?: continue
      putRecord(sub, shiftDate(baseDate, offset))
    }

    val daysArr = root.optJSONArray("days")
    if (daysArr != null) {
      for (i in 0 until daysArr.length()) {
        putRecord(daysArr.optJSONObject(i), null)
      }
    } else {
      val daysObj = root.optJSONObject("days")
      if (daysObj != null) {
        val keys = daysObj.keys()
        while (keys.hasNext()) {
          val k = keys.next()
          putRecord(daysObj.optJSONObject(k), k)
        }
      }
    }

    val topKeys = root.keys()
    while (topKeys.hasNext()) {
      val k = topKeys.next()
      if (datePattern.matches(k)) {
        putRecord(root.optJSONObject(k), k)
      }
    }
    return map
  }

  private fun shiftDate(dateStr: String, offsetDays: Int): String {
    val parts = dateStr.split("-")
    if (parts.size != 3) return dateStr
    val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"), Locale.US).apply {
      clear()
      set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt(), 12, 0, 0)
      add(Calendar.DAY_OF_MONTH, offsetDays)
    }
    val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    fmt.timeZone = TimeZone.getTimeZone("UTC")
    return fmt.format(cal.time)
  }

  fun readDaySchedule(json: String?, date: String, queue: String): DaySchedule {
    if (json.isNullOrBlank()) {
      return DaySchedule(date, "", emptyList(), false, null)
    }
    return try {
      val root = JSONObject(json)
      val records = collectDayRecords(root)
      val record = records[date] ?: return DaySchedule(
        date,
        "",
        emptyList(),
        false,
        root.optString("updatedAt", "").ifBlank { null }
      )
      val sourceStatus = record.optString("sourceStatus", root.optString("sourceStatus", ""))
      val queueObj = record.optJSONObject("queues")?.optJSONObject(queue)
      val rawTimeline = queueObj?.optJSONArray("timeline") ?: queueObj?.optJSONArray("intervals")
      val rawOutages = queueObj?.optJSONArray("outages")
      val intervals = normalizeIntervals(rawTimeline, rawOutages, sourceStatus)
      val published = (sourceStatus == "live" || sourceStatus == "no_outages") && intervals.isNotEmpty()
      val updatedAt = record.optString("updatedAt", root.optString("updatedAt", "")).ifBlank { null }
      DaySchedule(date, sourceStatus, intervals, published, updatedAt)
    } catch (_: Exception) {
      DaySchedule(date, "", emptyList(), false, null)
    }
  }

  fun dayFingerprint(json: String?, date: String, queue: String): String? {
    val schedule = readDaySchedule(json, date, queue)
    if (!schedule.published) return null
    val raw = buildString {
      append(schedule.date)
      append('|')
      append(schedule.sourceStatus)
      for (slot in schedule.intervals) {
        append('|')
        append(slot.start)
        append('-')
        append(slot.end)
        append(':')
        append(slot.status.name)
      }
    }
    return sha256(raw)
  }

  fun dayOutagesSummary(json: String?, date: String, queue: String): Pair<Boolean, String> {
    val schedule = readDaySchedule(json, date, queue)
    if (!schedule.published) return false to ""
    val outages = schedule.intervals.filter {
      it.status == SlotStatus.OFF || it.status == SlotStatus.POSSIBLE
    }
    if (outages.isEmpty()) {
      return true to "Відключень не заплановано"
    }
    val ranges = outages.joinToString(", ") {
      "${formatTime(it.start)}–${formatTime(it.end, it.end == 1440)}"
    }
    return true to "Вимкнення: $ranges"
  }

  private fun epochForKyivMinute(dayStartCal: Calendar, minuteOfDay: Int): Long {
    val cal = (dayStartCal.clone() as Calendar).apply {
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
      add(Calendar.MINUTE, minuteOfDay)
    }
    return cal.timeInMillis
  }

  fun computeLiveState(json: String?, queue: String, nowMs: Long = System.currentTimeMillis()): LiveState {
    val todayCal = kyivCalendar(nowMs)
    val todayDate = formatKyivDate(todayCal)
    val tomorrowCal = (todayCal.clone() as Calendar).apply {
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
      add(Calendar.DAY_OF_MONTH, 1)
    }
    val tomorrowDate = formatKyivDate(tomorrowCal)
    val tomorrowMidnightMs = tomorrowCal.timeInMillis

    val today = readDaySchedule(json, todayDate, queue)
    val tomorrow = readDaySchedule(json, tomorrowDate, queue)
    val nowMinute = todayCal.get(Calendar.HOUR_OF_DAY) * 60 + todayCal.get(Calendar.MINUTE)

    if (!today.published) {
      return LiveState(
        hasSchedule = false,
        status = SlotStatus.UNKNOWN,
        currentStart = 0,
        currentEnd = 1440,
        nextChangeEpochMs = null,
        nextChangeLabel = null,
        nextChangeIsOff = null,
        nextChangeStatus = null,
        nextOutageEpochMs = null,
        nextOutageStartLabel = null,
        nextOutageEndLabel = null,
        boundaryEpochMs = tomorrowMidnightMs,
        elapsedMinutes = 0,
        updatedAt = today.updatedAt
      )
    }

    val currentIdx = today.intervals.indexOfFirst { it.start <= nowMinute && nowMinute < it.end }
    if (currentIdx < 0) {
      val nextToday = today.intervals.firstOrNull { it.start > nowMinute }
      val boundaryMs = if (nextToday != null) {
        epochForKyivMinute(todayCal, nextToday.start)
      } else {
        tomorrowMidnightMs
      }
      return LiveState(
        hasSchedule = false,
        status = SlotStatus.UNKNOWN,
        currentStart = nowMinute,
        currentEnd = nextToday?.start ?: 1440,
        nextChangeEpochMs = null,
        nextChangeLabel = null,
        nextChangeIsOff = null,
        nextChangeStatus = null,
        nextOutageEpochMs = null,
        nextOutageStartLabel = null,
        nextOutageEndLabel = null,
        boundaryEpochMs = boundaryMs,
        elapsedMinutes = 0,
        updatedAt = today.updatedAt
      )
    }

    val current = today.intervals[currentIdx]

    var nextChangeEpochMs: Long? = null
    var nextChangeLabel: String? = null
    var nextChangeIsOff: Boolean? = null
    var nextChangeStatus: SlotStatus? = null

    if (current.end < 1440) {
      val nextInterval = today.intervals.getOrNull(currentIdx + 1)
      nextChangeEpochMs = epochForKyivMinute(todayCal, current.end)
      nextChangeLabel = formatTime(current.end, false)
      nextChangeStatus = nextInterval?.status
      nextChangeIsOff = when (nextInterval?.status) {
        SlotStatus.OFF, SlotStatus.POSSIBLE -> true
        SlotStatus.ON -> false
        else -> current.status == SlotStatus.ON
      }
    } else if (tomorrow.published && tomorrow.intervals.isNotEmpty()) {
      var cursor = 0
      var changeMinuteTomorrow: Int? = null
      var nextStatusTomorrow: SlotStatus? = null
      for (item in tomorrow.intervals) {
        if (item.start > cursor) {
          changeMinuteTomorrow = cursor
          nextStatusTomorrow = SlotStatus.UNKNOWN
          break
        }
        if (item.status != current.status) {
          changeMinuteTomorrow = item.start
          nextStatusTomorrow = item.status
          break
        }
        cursor = item.end
      }
      if (changeMinuteTomorrow != null && nextStatusTomorrow != SlotStatus.UNKNOWN) {
        nextChangeEpochMs = epochForKyivMinute(tomorrowCal, changeMinuteTomorrow)
        nextChangeLabel = formatTime(changeMinuteTomorrow, changeMinuteTomorrow == 1440)
        nextChangeStatus = nextStatusTomorrow
        nextChangeIsOff = when (nextStatusTomorrow) {
          SlotStatus.OFF, SlotStatus.POSSIBLE -> true
          SlotStatus.ON -> false
          else -> current.status == SlotStatus.ON
        }
      }
    }

    val boundaryMs = nextChangeEpochMs ?: epochForKyivMinute(todayCal, current.end)

    // Find next planned outage (OFF / POSSIBLE) in today or tomorrow for the 15-min pre-outage reminder
    var nextOutageEpochMs: Long? = null
    var nextOutageStartLabel: String? = null
    var nextOutageEndLabel: String? = null

    val nextOutageToday = today.intervals.firstOrNull {
      it.start > nowMinute && (it.status == SlotStatus.OFF || it.status == SlotStatus.POSSIBLE)
    }
    if (nextOutageToday != null) {
      nextOutageEpochMs = epochForKyivMinute(todayCal, nextOutageToday.start)
      nextOutageStartLabel = formatTime(nextOutageToday.start, false)
      val endMin = if (nextOutageToday.end == 1440 && tomorrow.published) {
        val cont = tomorrow.intervals.firstOrNull { it.start == 0 && it.status == nextOutageToday.status }
        cont?.end ?: 1440
      } else {
        nextOutageToday.end
      }
      nextOutageEndLabel = formatTime(endMin, endMin == 1440)
    } else if (tomorrow.published) {
      val firstTomorrowOutage = tomorrow.intervals.firstOrNull {
        (it.status == SlotStatus.OFF || it.status == SlotStatus.POSSIBLE) &&
          !(it.start == 0 && (current.status == SlotStatus.OFF || current.status == SlotStatus.POSSIBLE) && current.end == 1440)
      }
      if (firstTomorrowOutage != null) {
        nextOutageEpochMs = epochForKyivMinute(tomorrowCal, firstTomorrowOutage.start)
        nextOutageStartLabel = formatTime(firstTomorrowOutage.start, false)
        nextOutageEndLabel = formatTime(firstTomorrowOutage.end, firstTomorrowOutage.end == 1440)
      }
    }

    return LiveState(
      hasSchedule = current.status != SlotStatus.UNKNOWN,
      status = current.status,
      currentStart = current.start,
      currentEnd = current.end,
      nextChangeEpochMs = nextChangeEpochMs,
      nextChangeLabel = nextChangeLabel,
      nextChangeIsOff = nextChangeIsOff,
      nextChangeStatus = nextChangeStatus,
      nextOutageEpochMs = nextOutageEpochMs,
      nextOutageStartLabel = nextOutageStartLabel,
      nextOutageEndLabel = nextOutageEndLabel,
      boundaryEpochMs = boundaryMs,
      elapsedMinutes = maxOf(0, nowMinute - current.start),
      updatedAt = today.updatedAt
    )
  }

  /**
   * Computes a deterministic SHA-256 fingerprint over actual schedule slots only,
   * ignoring volatile fields such as isLightOn, currentPeriod, nextChangeAt, and updatedAt.
   */
  fun scheduleFingerprint(json: String): String {
    val canonical = try {
      val root = JSONObject(json)
      val records = collectDayRecords(root)
      val sortedDates = records.keys.sorted()
      val snapshot = JSONArray()
      for (date in sortedDates) {
        val record = records[date] ?: continue
        val sourceStatus = record.optString("sourceStatus", root.optString("sourceStatus", ""))
        val dayEntry = JSONObject()
        dayEntry.put("date", date)
        dayEntry.put("sourceStatus", sourceStatus)

        val queuesObj = record.optJSONObject("queues")
        val normalizedQueues = JSONObject()
        if (queuesObj != null) {
          val queueNames = mutableListOf<String>()
          val it = queuesObj.keys()
          while (it.hasNext()) queueNames.add(it.next())
          queueNames.sort()
          for (q in queueNames) {
            val qObj = queuesObj.optJSONObject(q) ?: continue
            val intervals = normalizeIntervals(
              qObj.optJSONArray("timeline") ?: qObj.optJSONArray("intervals"),
              qObj.optJSONArray("outages"),
              sourceStatus
            )
            val arr = JSONArray()
            for (slot in intervals) {
              arr.put("${slot.start}-${slot.end}:${slot.status.name}")
            }
            normalizedQueues.put(q, arr)
          }
        }
        dayEntry.put("queues", normalizedQueues)
        snapshot.put(dayEntry)
      }
      snapshot.toString()
    } catch (_: Exception) {
      json
    }
    return sha256(canonical)
  }

  private fun sha256(input: String): String =
    MessageDigest.getInstance("SHA-256")
      .digest(input.toByteArray(Charsets.UTF_8))
      .joinToString("") { "%02x".format(it) }
}
