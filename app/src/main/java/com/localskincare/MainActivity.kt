package com.localskincare

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import com.localskincare.core.LocalSkincareApp
import com.localskincare.core.theme.LocalSkincareTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            LocalSkincareTheme {
                LocalSkincareApp()
            }
        }
    }
}
