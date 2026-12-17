package app.taoba.locationsettings

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.location.LocationManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.location.LocationManagerCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class OpenSettingsArgs {
    lateinit var page: String
}

// Android's location switch and the two settings pages the location dialog
// opens (#201). Both pages may be missing on a device, so each falls back to
// the main settings page.
@TauriPlugin
class LocationSettingsPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun isLocationEnabled(invoke: Invoke) {
        val manager = activity.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val answer = JSObject()
        answer.put("enabled", LocationManagerCompat.isLocationEnabled(manager))
        invoke.resolve(answer)
    }

    @Command
    fun openSettings(invoke: Invoke) {
        val args = invoke.parseArgs(OpenSettingsArgs::class.java)
        val page = when (args.page) {
            "location" -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            "app" -> Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", activity.packageName, null)
            )
            else -> {
                invoke.reject("unknown settings page: ${args.page}")
                return
            }
        }
        for (intent in listOf(page, Intent(Settings.ACTION_SETTINGS))) {
            try {
                startActivityForResult(invoke, intent, "settingsClosed")
                return
            } catch (e: ActivityNotFoundException) {
                continue
            }
        }
        invoke.reject("no settings page to open")
    }

    @ActivityCallback
    private fun settingsClosed(invoke: Invoke, result: ActivityResult) {
        invoke.resolve()
    }
}
