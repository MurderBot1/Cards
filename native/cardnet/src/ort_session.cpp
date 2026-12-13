#include "cardnet/ort_session.hpp"

#include <onnxruntime_cxx_api.h>

#include <cctype>
#include <cstdlib>
#include <stdexcept>
#include <string>

#ifdef _WIN32
#include <windows.h>
#endif
#ifdef __ANDROID__
#include <sys/system_properties.h>
#endif

namespace cardnet {

int tuning(const char* name, int fallback) {
#ifdef __ANDROID__
    char value[PROP_VALUE_MAX] = {0};
    const std::string prop = std::string("debug.binder.") + name;
    if (__system_property_get(prop.c_str(), value) > 0) return std::atoi(value);
    return fallback;
#else
    std::string env = "BINDER_";
    for (const char* c = name; *c; ++c) env += static_cast<char>(std::toupper(static_cast<unsigned char>(*c)));
    const char* value = std::getenv(env.c_str());
    return value && *value ? std::atoi(value) : fallback;
#endif
}

namespace {

// One shared Ort::Env for the whole process — required by ONNX Runtime,
// and cheap to share across every OrtSession instance. Meyer's singleton
// is thread-safe init in C++11+.
Ort::Env& shared_env() {
    static Ort::Env env(ORT_LOGGING_LEVEL_WARNING, "cardnet");
    return env;
}

#ifdef _WIN32
std::wstring to_ort_path(const std::string& utf8) {
    if (utf8.empty()) return std::wstring();
    int len = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
    std::wstring wide(len, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), wide.data(), len);
    return wide;
}
#endif

} // namespace

struct OrtSession::Impl {
    Ort::Session session{nullptr};
    Ort::AllocatorWithDefaultOptions allocator;
    Ort::MemoryInfo memory_info = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);

    std::string input_name;
    std::vector<std::string> output_names;
    std::vector<const char*> input_names_c;
    std::vector<const char*> output_names_c;
};

OrtSession::OrtSession(const std::string& model_path, int num_threads) : impl_(new Impl()) {
    try {
        Ort::SessionOptions options;
        const int threads = num_threads > 0 ? num_threads : tuning("ort_threads", 0);
        if (threads > 0) options.SetIntraOpNumThreads(threads);
        if (tuning("ort_spin", 1) == 0) options.AddConfigEntry("session.intra_op.allow_spinning", "0");
        // XNNPACK: ONNX Runtime's other CPU backend (ARM-tuned fp32 convolution/matmul kernels). Same precision, but it
        // sums in a different order, so only worth taking if a real-card check shows identical results; off unless set.
        if (const int xnn = tuning("ort_xnnpack", 0); xnn > 0) {
            try {
                options.AppendExecutionProvider("XNNPACK", {{"intra_op_num_threads", std::to_string(xnn)}});
                options.SetIntraOpNumThreads(1);  // XNNPACK brings its own pool
            } catch (const Ort::Exception&) {
                // this build of ONNX Runtime has no XNNPACK: carry on with the default CPU backend
            }
        }
        // memory planning: ONNX Runtime plans buffers per input shape and remembers the plan; the OCR models see a
        // different width on nearly every call, so that bookkeeping may cost more than it saves (to be measured)
        if (tuning("ort_mempattern", 1) == 0) options.DisableMemPattern();
        if (tuning("ort_arena", 1) == 0) options.DisableCpuMemArena();
        options.SetGraphOptimizationLevel(ORT_ENABLE_ALL);

#ifdef _WIN32
        std::wstring wpath = to_ort_path(model_path);
        impl_->session = Ort::Session(shared_env(), wpath.c_str(), options);
#else
        impl_->session = Ort::Session(shared_env(), model_path.c_str(), options);
#endif

        if (impl_->session.GetInputCount() != 1) {
            throw std::runtime_error("cardnet: OrtSession only supports single-input models, '" + model_path +
                                     "' has " + std::to_string(impl_->session.GetInputCount()));
        }
        auto in_name = impl_->session.GetInputNameAllocated(0, impl_->allocator);
        impl_->input_name = in_name.get();

        std::size_t n_out = impl_->session.GetOutputCount();
        impl_->output_names.reserve(n_out);
        for (std::size_t i = 0; i < n_out; ++i) {
            auto out_name = impl_->session.GetOutputNameAllocated(i, impl_->allocator);
            impl_->output_names.emplace_back(out_name.get());
        }

        impl_->input_names_c = {impl_->input_name.c_str()};
        impl_->output_names_c.reserve(n_out);
        for (auto& s : impl_->output_names) impl_->output_names_c.push_back(s.c_str());
    } catch (const Ort::Exception& e) {
        throw std::runtime_error("cardnet: failed to load ONNX model '" + model_path + "': " + e.what());
    }
}

OrtSession::~OrtSession() = default;
OrtSession::OrtSession(OrtSession&&) noexcept = default;
OrtSession& OrtSession::operator=(OrtSession&&) noexcept = default;

std::size_t OrtSession::num_outputs() const { return impl_->output_names.size(); }

std::vector<OrtSession::Tensor> OrtSession::run(const float* input_data,
                                                 const std::vector<std::int64_t>& input_shape) {
    try {
        std::int64_t count = 1;
        for (auto d : input_shape) count *= d;

        Ort::Value input_tensor = Ort::Value::CreateTensor<float>(
            impl_->memory_info, const_cast<float*>(input_data), static_cast<std::size_t>(count),
            input_shape.data(), input_shape.size());

        auto outputs = impl_->session.Run(Ort::RunOptions{nullptr}, impl_->input_names_c.data(), &input_tensor, 1,
                                          impl_->output_names_c.data(), impl_->output_names_c.size());

        std::vector<Tensor> results;
        results.reserve(outputs.size());
        for (auto& value : outputs) {
            auto info = value.GetTensorTypeAndShapeInfo();
            if (info.GetElementType() != ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT) {
                throw std::runtime_error("cardnet: OrtSession only supports float32 outputs (got ONNX tensor "
                                         "element type " +
                                         std::to_string(static_cast<int>(info.GetElementType())) + ")");
            }
            Tensor t;
            t.shape = info.GetShape();
            std::size_t n = static_cast<std::size_t>(info.GetElementCount());
            const float* data = value.GetTensorData<float>();
            t.data.assign(data, data + n);
            results.push_back(std::move(t));
        }
        return results;
    } catch (const Ort::Exception& e) {
        throw std::runtime_error(std::string("cardnet: ONNX Runtime inference failed: ") + e.what());
    }
}

} // namespace cardnet
