package com.localskincare.core

import android.content.Context
import com.localskincare.BuildConfig
import com.localskincare.data.local.SessionStore
import com.localskincare.data.remote.AddressApi
import com.localskincare.data.remote.ApiClient
import com.localskincare.data.remote.AuthApi
import com.localskincare.data.remote.CartApi
import com.localskincare.data.remote.CatalogApi
import com.localskincare.data.remote.HttpAddressApi
import com.localskincare.data.remote.HttpAuthApi
import com.localskincare.data.remote.HttpCartApi
import com.localskincare.data.remote.HttpCatalogApi
import com.localskincare.data.remote.HttpOrderApi
import com.localskincare.data.remote.HttpPaymentApi
import com.localskincare.data.remote.OrderApi
import com.localskincare.data.remote.PaymentApi
import com.localskincare.data.repository.AddressRepository
import com.localskincare.data.repository.AuthRepository
import com.localskincare.data.repository.CartRepository
import com.localskincare.data.repository.CatalogRepository
import com.localskincare.data.repository.OrderRepository
import com.localskincare.data.repository.PaymentRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/**
 * Manual dependency container, created once by [com.localskincare.LumaApplication].
 * All repositories share one HTTP client, session store and app scope.
 */
class AppContainer(context: Context) {
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val sessionStore = SessionStore(context)

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private val apiClient = ApiClient(
        baseUrl = BuildConfig.API_BASE_URL,
        httpClient = httpClient,
        tokenProvider = { sessionStore.token },
    )

    private val authApi: AuthApi = HttpAuthApi(apiClient)
    private val catalogApi: CatalogApi = HttpCatalogApi(apiClient)
    private val cartApi: CartApi = HttpCartApi(apiClient)
    private val orderApi: OrderApi = HttpOrderApi(apiClient)
    private val addressApi: AddressApi = HttpAddressApi(apiClient)
    private val paymentApi: PaymentApi = HttpPaymentApi(apiClient)

    val authRepository = AuthRepository(authApi, sessionStore, appScope)
    val catalogRepository = CatalogRepository(catalogApi)
    val cartRepository = CartRepository(cartApi, authRepository, appScope)
    val orderRepository = OrderRepository(orderApi, authRepository)
    val addressRepository = AddressRepository(addressApi, authRepository)
    val paymentRepository = PaymentRepository(paymentApi, authRepository)

    init {
        authRepository.restoreSession()
    }
}
