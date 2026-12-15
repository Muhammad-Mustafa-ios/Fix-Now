package pk.fixnow.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

@CapacitorPlugin(name = "FixNowDsa")
class FixNowDsaPlugin : Plugin() {

    companion object {
        init {
            System.loadLibrary("fixnow_jni")
        }
    }

    private external fun nativeMatchTechnicians(
        category: String,
        problemName: String,
        area: String,
        baseFeePKR: Int,
        techniciansTable: String
    ): String

    @PluginMethod
    fun matchTechnicians(call: PluginCall) {
        val category = call.getString("categoryId") ?: "electrical"
        val problemName = call.getString("problemName") ?: ""
        val area = call.getString("area") ?: ""
        val baseVisitFee = call.getInt("baseVisitFee") ?: 1200
        val techniciansTable = call.getString("techniciansTable") ?: ""

        if (problemName.isEmpty() || area.isEmpty()) {
            call.reject("problemName and area are required.")
            return
        }

        val jsonStr = nativeMatchTechnicians(
            category,
            problemName,
            area,
            baseVisitFee,
            techniciansTable
        )
        val parsed = JSObject.fromJSONObject(JSONObject(jsonStr))
        call.resolve(parsed)
    }
}
