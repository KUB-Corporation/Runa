package com.kubcorporation.runa

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File

class MainActivity : Activity() {
  companion object {
    const val STATUS_UPDATED_ACTION = "com.kubcorporation.runa.STATUS_UPDATED"
  }

  private lateinit var webView: WebView
  private var lastTopInsetDp = 0
  private var lastRightInsetDp = 0
  private var lastBottomInsetDp = 0
  private var lastLeftInsetDp = 0

  private val statusReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      webView.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('runa:status-updated'))",
        null
      )
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    requestNotifications()

    webView = WebView(this)
    webView.setBackgroundColor(Color.parseColor("#0F0F11"))
    setContentView(webView)

    ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val density = resources.displayMetrics.density.coerceAtLeast(1f)
      lastTopInsetDp = (bars.top / density).toInt()
      lastRightInsetDp = (bars.right / density).toInt()
      lastBottomInsetDp = (bars.bottom / density).toInt()
      lastLeftInsetDp = (bars.left / density).toInt()
      pushNativeInsets()
      insets
    }

    webView.webViewClient = object : WebViewClient() {
      override fun onPageFinished(view: WebView?, url: String?) {
        super.onPageFinished(view, url)
        pushNativeInsets()
      }
    }
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    webView.settings.useWideViewPort = true
    webView.settings.loadWithOverviewMode = true
    webView.settings.cacheMode = WebSettings.LOAD_DEFAULT
    webView.settings.mediaPlaybackRequiresUserGesture = false
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    webView.isVerticalScrollBarEnabled = false
    webView.isHorizontalScrollBarEnabled = false
    webView.addJavascriptInterface(RunaNativeBridge(this), "RunaNative")

    val queue = RunaPrefs.selectedQueue(this)
    RunaNotifications.showStatus(this, queue)
    RunaAlarmScheduler.scheduleNext(this)
    RunaSyncWorker.ensureScheduled(this)
    RunaSyncWorker.enqueueInitialRefresh(this)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(
        statusReceiver,
        IntentFilter(STATUS_UPDATED_ACTION),
        Context.RECEIVER_NOT_EXPORTED
      )
    } else {
      registerReceiver(statusReceiver, IntentFilter(STATUS_UPDATED_ACTION))
    }
    webView.loadUrl("file:///android_asset/www/index.html")
  }

  override fun onResume() {
    super.onResume()
    RunaSyncWorker.enqueueFastRefresh(this)
  }

  override fun onDestroy() {
    unregisterReceiver(statusReceiver)
    webView.destroy()
    super.onDestroy()
  }

  override fun onBackPressed() {
    if (webView.canGoBack()) {
      webView.goBack()
    } else {
      super.onBackPressed()
    }
  }

  private fun pushNativeInsets() {
    if (!::webView.isInitialized) return
    val js = """
      (function(){
        var root = document.documentElement;
        if (!root) return;
        root.style.setProperty('--native-inset-top', '${lastTopInsetDp}px');
        root.style.setProperty('--native-inset-right', '${lastRightInsetDp}px');
        root.style.setProperty('--native-inset-bottom', '${lastBottomInsetDp}px');
        root.style.setProperty('--native-inset-left', '${lastLeftInsetDp}px');
      })();
    """.trimIndent()
    webView.post { webView.evaluateJavascript(js, null) }
  }

  private fun requestNotifications() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    if (ContextCompat.checkSelfPermission(
        this,
        Manifest.permission.POST_NOTIFICATIONS
      ) != PackageManager.PERMISSION_GRANTED
    ) {
      ActivityCompat.requestPermissions(
        this,
        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
        1001
      )
    }
  }

  inner class RunaNativeBridge(private val context: Context) {
    @JavascriptInterface
    fun getStatusJson(): String = RunaPrefs.scheduleJson(context) ?: ""

    @JavascriptInterface
    fun cacheStatusJson(json: String) {
      RunaSyncWorker.cacheFromWeb(context, json)
    }

    @JavascriptInterface
    fun getSelectedQueue(): String = RunaPrefs.selectedQueue(context) ?: ""

    @JavascriptInterface
    fun setSelectedQueue(queue: String) {
      RunaPrefs.setSelectedQueue(context, queue)
      val json = RunaPrefs.scheduleJson(context)
      if (!json.isNullOrBlank()) {
        val todayCal = RunaTimelineModel.kyivCalendar()
        val todayDate = RunaTimelineModel.formatKyivDate(todayCal)
        val tomorrowCal = (todayCal.clone() as java.util.Calendar).apply {
          add(java.util.Calendar.DAY_OF_MONTH, 1)
        }
        val tomorrowDate = RunaTimelineModel.formatKyivDate(tomorrowCal)
        val todayFp = RunaTimelineModel.dayFingerprint(json, todayDate, queue)
        val tomorrowFp = RunaTimelineModel.dayFingerprint(json, tomorrowDate, queue)
        val (tomorrowPub, _) = RunaTimelineModel.dayOutagesSummary(json, tomorrowDate, queue)
        RunaPrefs.storeQueueDayFingerprints(context, queue, todayFp, tomorrowFp, tomorrowPub)
      }
      RunaNotifications.showStatus(context, queue)
      RunaAlarmScheduler.scheduleNext(context)
    }

    @JavascriptInterface
    fun isScheduleNotifyEnabled(): Boolean = RunaPrefs.isScheduleNotifyEnabled(context)

    @JavascriptInterface
    fun setScheduleNotifyEnabled(enabled: Boolean) {
      RunaPrefs.setScheduleNotifyEnabled(context, enabled)
      if (enabled) {
        runOnUiThread { requestNotifications() }
      }
    }

    @JavascriptInterface
    fun isPowerEventNotifyEnabled(): Boolean = RunaPrefs.isPowerEventNotifyEnabled(context)

    @JavascriptInterface
    fun setPowerEventNotifyEnabled(enabled: Boolean) {
      RunaPrefs.setPowerEventNotifyEnabled(context, enabled)
      if (enabled) {
        runOnUiThread { requestNotifications() }
      }
    }

    @JavascriptInterface
    fun isWarn15MinEnabled(): Boolean = RunaPrefs.isWarn15MinEnabled(context)

    @JavascriptInterface
    fun setWarn15MinEnabled(enabled: Boolean) {
      RunaPrefs.setWarn15MinEnabled(context, enabled)
      if (enabled) {
        runOnUiThread { requestNotifications() }
      }
      RunaAlarmScheduler.scheduleNext(context)
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
      runOnUiThread { requestNotifications() }
    }

    @JavascriptInterface
    fun refreshStatus() {
      RunaSyncWorker.enqueueRefresh(context)
    }

    @JavascriptInterface
    fun forceSyncNow() {
      RunaSyncWorker.enqueueRefresh(context)
    }

    @JavascriptInterface
    fun sendTestNotification() {
      runOnUiThread {
        if (!RunaNotifications.canPost(context)) {
          requestNotifications()
        } else {
          RunaNotifications.showTestNotification(context, RunaPrefs.selectedQueue(context))
        }
      }
    }

    @JavascriptInterface
    fun shareImage(base64Png: String, title: String, text: String) {
      runOnUiThread {
        try {
          val pureBase64 = base64Png.substringAfter("base64,", base64Png)
          val bytes = Base64.decode(pureBase64, Base64.DEFAULT)
          val sharedDir = File(context.cacheDir, "shared").apply { mkdirs() }
          val imageFile = File(sharedDir, "runa-schedule.png")
          imageFile.writeBytes(bytes)

          val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            imageFile
          )
          val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
            if (text.isNotBlank()) putExtra(Intent.EXTRA_TEXT, text)
            clipData = ClipData.newRawUri("Runa Schedule", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          }
          val chooserTitle = title.ifBlank { "Поділитися графіком" }
          val chooser = Intent.createChooser(sendIntent, chooserTitle).apply {
            if (context !is Activity) {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          }
          context.startActivity(chooser)
        } catch (_: Exception) {
          shareText(title, text)
        }
      }
    }

    @JavascriptInterface
    fun shareText(title: String, text: String) {
      runOnUiThread {
        try {
          val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
            putExtra(Intent.EXTRA_TEXT, text)
          }
          val chooserTitle = title.ifBlank { "Поділитися графіком" }
          val chooser = Intent.createChooser(sendIntent, chooserTitle).apply {
            if (context !is Activity) {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
          }
          context.startActivity(chooser)
        } catch (_: Exception) {
          // Ignore if no share target is installed.
        }
      }
    }
  }
}
