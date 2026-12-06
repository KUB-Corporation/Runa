package com.kubcorporation.runa

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RunaTimelineModelTest {
  private val kyivTz: TimeZone = TimeZone.getTimeZone("Europe/Kyiv")

  private fun kyivEpoch(year: Int, month: Int, day: Int, hour: Int, minute: Int): Long {
    return Calendar.getInstance(kyivTz, Locale.US).apply {
      set(year, month - 1, day, hour, minute, 0)
      set(Calendar.MILLISECOND, 0)
    }.timeInMillis
  }

  private fun buildJson(
    todayDate: String,
    todaySlots: String,
    tomorrowDate: String? = null,
    tomorrowSlots: String? = null,
    tomorrowPublished: Boolean = true
  ): String {
    val tomorrowEntry = if (tomorrowDate != null && tomorrowSlots != null) {
      val status = if (tomorrowPublished) "live" else "waiting"
      """
      ,"$tomorrowDate": {
        "date": "$tomorrowDate",
        "sourceStatus": "$status",
        "queues": {
          "1.1": { "timeline": $tomorrowSlots }
        }
      }
      """
    } else {
      ""
    }
    return """
      {
        "updatedAt": "2026-06-10T10:00:00+03:00",
        "days": {
          "$todayDate": {
            "date": "$todayDate",
            "sourceStatus": "live",
            "queues": {
              "1.1": { "timeline": $todaySlots }
            }
          }
          $tomorrowEntry
        }
      }
    """.trimIndent()
  }

  @Test
  fun onToOutageToday() {
    val json = buildJson(
      todayDate = "2026-06-10",
      todaySlots = """
        [
          {"from": "00:00", "to": "10:00", "status": "on"},
          {"from": "10:00", "to": "14:00", "status": "off"},
          {"from": "14:00", "to": "24:00", "status": "on"}
        ]
      """.trimIndent()
    )
    val nowMs = kyivEpoch(2026, 6, 10, 8, 30)
    val expectedChangeMs = kyivEpoch(2026, 6, 10, 10, 0)

    val live = RunaTimelineModel.computeLiveState(json, "1.1", nowMs)

    assertTrue(live.hasSchedule)
    assertEquals(RunaTimelineModel.SlotStatus.ON, live.status)
    assertEquals(expectedChangeMs, live.nextChangeEpochMs)
    assertEquals("10:00", live.nextChangeLabel)
    assertEquals(RunaTimelineModel.SlotStatus.OFF, live.nextChangeStatus)
    assertEquals(true, live.nextChangeIsOff)
    assertEquals(expectedChangeMs, live.boundaryEpochMs)
  }

  @Test
  fun offMiddleOfDay() {
    val json = buildJson(
      todayDate = "2026-06-10",
      todaySlots = """
        [
          {"from": "00:00", "to": "10:00", "status": "on"},
          {"from": "10:00", "to": "14:00", "status": "off"},
          {"from": "14:00", "to": "24:00", "status": "on"}
        ]
      """.trimIndent()
    )
    val nowMs = kyivEpoch(2026, 6, 10, 11, 15)
    val expectedChangeMs = kyivEpoch(2026, 6, 10, 14, 0)

    val live = RunaTimelineModel.computeLiveState(json, "1.1", nowMs)

    assertTrue(live.hasSchedule)
    assertEquals(RunaTimelineModel.SlotStatus.OFF, live.status)
    assertEquals(expectedChangeMs, live.nextChangeEpochMs)
    assertEquals("14:00", live.nextChangeLabel)
    assertEquals(RunaTimelineModel.SlotStatus.ON, live.nextChangeStatus)
    assertEquals(false, live.nextChangeIsOff)
    assertEquals(expectedChangeMs, live.boundaryEpochMs)
  }

  @Test
  fun offCrossingMidnightIntoTomorrow() {
    val json = buildJson(
      todayDate = "2026-06-10",
      todaySlots = """
        [
          {"from": "00:00", "to": "22:00", "status": "on"},
          {"from": "22:00", "to": "24:00", "status": "off"}
        ]
      """.trimIndent(),
      tomorrowDate = "2026-06-11",
      tomorrowSlots = """
        [
          {"from": "00:00", "to": "02:30", "status": "off"},
          {"from": "02:30", "to": "24:00", "status": "on"}
        ]
      """.trimIndent()
    )
    val nowMs = kyivEpoch(2026, 6, 10, 23, 10)
    val expectedMergedEndMs = kyivEpoch(2026, 6, 11, 2, 30)

    val live = RunaTimelineModel.computeLiveState(json, "1.1", nowMs)

    assertTrue(live.hasSchedule)
    assertEquals(RunaTimelineModel.SlotStatus.OFF, live.status)
    assertEquals(expectedMergedEndMs, live.nextChangeEpochMs)
    assertEquals("02:30", live.nextChangeLabel)
    assertEquals(RunaTimelineModel.SlotStatus.ON, live.nextChangeStatus)
    assertEquals(false, live.nextChangeIsOff)
    assertEquals(expectedMergedEndMs, live.boundaryEpochMs)
  }

  @Test
  fun offUntilMidnightWithTomorrowUnpublished() {
    val json = buildJson(
      todayDate = "2026-06-10",
      todaySlots = """
        [
          {"from": "00:00", "to": "22:00", "status": "on"},
          {"from": "22:00", "to": "24:00", "status": "off"}
        ]
      """.trimIndent(),
      tomorrowDate = "2026-06-11",
      tomorrowSlots = "[]",
      tomorrowPublished = false
    )
    val nowMs = kyivEpoch(2026, 6, 10, 23, 10)
    val expectedMidnightMs = kyivEpoch(2026, 6, 11, 0, 0)

    val live = RunaTimelineModel.computeLiveState(json, "1.1", nowMs)

    assertTrue(live.hasSchedule)
    assertEquals(RunaTimelineModel.SlotStatus.OFF, live.status)
    assertNull(live.nextChangeEpochMs)
    assertNull(live.nextChangeLabel)
    assertNull(live.nextChangeStatus)
    assertEquals(expectedMidnightMs, live.boundaryEpochMs)
  }

  @Test
  fun possibleCurrentAndNextPossible() {
    val json = buildJson(
      todayDate = "2026-06-10",
      todaySlots = """
        [
          {"from": "00:00", "to": "08:00", "status": "on"},
          {"from": "08:00", "to": "12:00", "status": "possible"},
          {"from": "12:00", "to": "24:00", "status": "on"}
        ]
      """.trimIndent()
    )
    val duringOnMs = kyivEpoch(2026, 6, 10, 7, 0)
    val liveOn = RunaTimelineModel.computeLiveState(json, "1.1", duringOnMs)
    assertEquals(RunaTimelineModel.SlotStatus.ON, liveOn.status)
    assertEquals(RunaTimelineModel.SlotStatus.POSSIBLE, liveOn.nextChangeStatus)
    assertEquals(kyivEpoch(2026, 6, 10, 8, 0), liveOn.nextChangeEpochMs)

    val duringPossibleMs = kyivEpoch(2026, 6, 10, 9, 0)
    val livePossible = RunaTimelineModel.computeLiveState(json, "1.1", duringPossibleMs)
    assertTrue(livePossible.hasSchedule)
    assertEquals(RunaTimelineModel.SlotStatus.POSSIBLE, livePossible.status)
    assertEquals(RunaTimelineModel.SlotStatus.ON, livePossible.nextChangeStatus)
    assertEquals(kyivEpoch(2026, 6, 10, 12, 0), livePossible.nextChangeEpochMs)
    assertEquals("12:00", livePossible.nextChangeLabel)
  }

  @Test
  fun noSchedule() {
    val nowMs = kyivEpoch(2026, 6, 10, 12, 0)
    val live = RunaTimelineModel.computeLiveState(null, "1.1", nowMs)

    assertFalse(live.hasSchedule)
    assertEquals(RunaTimelineModel.SlotStatus.UNKNOWN, live.status)
    assertNull(live.nextChangeEpochMs)
    assertNull(live.nextChangeLabel)
    assertNull(live.nextChangeStatus)
  }
}
