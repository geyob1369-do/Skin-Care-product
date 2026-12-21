package com.localskincare

import android.app.Application
import com.localskincare.core.AppContainer

/** Application entry point that owns the manual dependency container. */
class LumaApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
