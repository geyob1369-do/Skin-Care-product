package com.localskincare.navigation

object ProductRoutes {
    const val CatalogPattern = "catalog/{categoryId}"
    const val ProductDetailsPattern = "product/{productId}?source={source}"
    const val Checkout = "checkout"
    const val OrderDetailsPattern = "order/{orderId}"

    fun catalog(categoryId: Int): String = "catalog/$categoryId"

    fun productDetails(productId: Int, sourceTab: String): String =
        "product/$productId?source=$sourceTab"

    fun orderDetails(orderId: Int): String = "order/$orderId"
}
