package com.localskincare.data.repository

import com.localskincare.data.remote.ApiException
import com.localskincare.data.remote.CheckoutRequestDto
import com.localskincare.data.remote.OrderApi
import com.localskincare.data.remote.toDetail
import com.localskincare.data.remote.toDto
import com.localskincare.data.remote.toSummary
import com.localskincare.models.DeliveryInput
import com.localskincare.models.OrderDetail
import com.localskincare.models.OrderSummary
import com.localskincare.models.PageResult

/** Customer orders: checkout, history, details and cancellation. */
class OrderRepository(
    private val api: OrderApi,
    private val authRepository: AuthRepository,
) {
    suspend fun checkout(delivery: DeliveryInput): OrderDetail = handleApi {
        api.checkout(CheckoutRequestDto(delivery.toDto())).order.toDetail()
    }

    suspend fun orders(page: Int, limit: Int): PageResult<OrderSummary> = handleApi {
        val response = api.orders(page, limit)
        PageResult(
            items = response.orders.map { it.toSummary() },
            page = response.pagination.page,
            limit = response.pagination.limit,
            total = response.pagination.total,
            totalPages = response.pagination.totalPages,
        )
    }

    suspend fun order(id: Int): OrderDetail = handleApi {
        api.order(id).order.toDetail()
    }

    suspend fun cancelOrder(id: Int): OrderDetail = handleApi {
        api.cancelOrder(id).order.toDetail()
    }

    private suspend fun <T> handleApi(block: suspend () -> T): T = try {
        block()
    } catch (err: ApiException) {
        authRepository.handleApiFailure(err)
        throw err
    }
}
