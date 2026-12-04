package com.kubcorporation.runa

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : Activity() {
  companion object {
    const val STATUS_UPDATED_ACTION = "com.kubcorporation.runa.STATUS_UPDATED"
  }

  private lateinit var webView: WebView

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
    requestNotifications()

    webView = WebView(this)
    setContentView(webView)
    webView.webViewClient = WebViewClient()
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    webView.settings.cacheMode = WebSettings.LOAD_DEFAULT
    webView.settings.mediaPlaybackRequiresUserGesture = false
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    webView.addJavascriptInterface(RunaNativeBridge(this), "RunaNative")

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

  override fun onDestroy() {
    unregisterReceiver(statusReceiver)
    super.onDestroy()
  }

  override fun onBackPressed() {
    if (webView.canGoBack()) {
      webView.goBack()
    } else {
      super.onBackPressed()
    }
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

  class RunaNativeBridge(private val context: Context) {
    @JavascriptInterface
    fun getStatusJson(): String = RunaPrefs.scheduleJson(context) ?: ""

    @JavascriptInterface
    fun getSelectedQueue(): String = RunaPrefs.selectedQueue(context) ?: ""

    @JavascriptInterface
    fun setSelectedQueue(queue: String) {
      RunaPrefs.setSelectedQueue(context, queue)
    }

    @JavascriptInterface
    fun refreshStatus() {
      RunaSyncWorker.enqueueRefresh(context)
    }
  }
}
