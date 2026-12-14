package com.localskincare.navigation

object ProductRoutes {
    const val CatalogPattern = "catalog/{categoryId}"
    const val ProductDetailsPattern = "product/{productId}?source={source}"

    fun catalog(categoryId: String): String = "catalog/$categoryId"

    fun productDetails(productId: String, sourceTab: String): String =
        "product/$productId?source=$sourceTab"
}
