package com.localskincare.presentation.cart

import androidx.compose.runtime.Stable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.snapshots.SnapshotStateMap
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import com.localskincare.models.Product

/** App-scoped cart state, owned by the navigation host and restored across configuration changes. */
@Stable
class CartState(initialQuantities: Map<String, Int> = emptyMap()) {
    private val quantities: SnapshotStateMap<String, Int> = mutableStateMapOf<String, Int>().apply {
        putAll(initialQuantities.filterValues { it > 0 })
    }

    val itemCount: Int
        get() = quantities.values.sum()

    val lineQuantities: Map<String, Int>
        get() = quantities.toMap()

    fun quantityOf(productId: String): Int = quantities[productId] ?: 0

    fun add(product: Product, quantity: Int = 1) {
        if (product.availableQuantity <= 0 || quantity <= 0) return
        quantities[product.id] =
            (quantityOf(product.id) + quantity).coerceAtMost(product.availableQuantity)
    }

    fun setQuantity(product: Product, quantity: Int) {
        when {
            quantity <= 0 -> quantities.remove(product.id)
            product.availableQuantity <= 0 -> quantities.remove(product.id)
            else -> quantities[product.id] = quantity.coerceAtMost(product.availableQuantity)
        }
    }

    fun remove(productId: String) {
        quantities.remove(productId)
    }

    companion object {
        val Saver: Saver<CartState, Any> = listSaver<CartState, String>(
            save = { cart ->
                cart.quantities.flatMap { (productId, quantity) ->
                    listOf(productId, quantity.toString())
                }
            },
            restore = { savedItems ->
                val restored = savedItems.chunked(2).mapNotNull { pair ->
                    val productId = pair.getOrNull(0)
                    val quantity = pair.getOrNull(1)?.toIntOrNull()
                    if (productId != null && quantity != null && quantity > 0) {
                        productId to quantity
                    } else {
                        null
                    }
                }.toMap()
                CartState(restored)
            },
        )
    }
}
