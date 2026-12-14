package com.localskincare.navigation

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.ui.graphics.vector.ImageVector

enum class AppDestination(
    val route: String,
    val label: String,
    val icon: ImageVector,
) {
    Home(route = "home", label = "Home", icon = Icons.Filled.Home),
    Categories(route = "categories", label = "Categories", icon = Icons.AutoMirrored.Filled.List),
    Cart(route = "cart", label = "Cart", icon = Icons.Filled.ShoppingCart),
    Orders(route = "orders", label = "Orders", icon = Icons.Filled.CheckCircle),
    Profile(route = "profile", label = "Profile", icon = Icons.Filled.Person),
}
