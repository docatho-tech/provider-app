import { API_ENDPOINTS } from "@/constants/APIEndpoints";
import { STORAGE_KEYS } from "@/constants/base";
import { clearSessionAndRedirect } from "@/contexts/authenticationContext";
import AsyncStorageService from "@/utils/storage";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import { useMemo, useState } from "react";
import Toast from "react-native-toast-message";
import { useLoading } from "./useLoading";

export const standardInstance = axios.create({
  baseURL: process.env.EXPO_PUBLIC_API_URL,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
  timeout: 10000,
});

const chatInstance = axios.create({
  baseURL: process.env.EXPO_PUBLIC_CHAT_BACKEND_URL,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
  timeout: 10000,
});

const fileInstance = axios.create({
  baseURL: process.env.EXPO_PUBLIC_API_URL,
  headers: {
    "Content-Type": "multipart/form-data",
  },
  timeout: 10000,
});

/*
 * Attach the token once per instance, at module load.
 *
 * It used to be registered inside every request helper, so each call
 * permanently added another interceptor to the same shared instance and every
 * later request ran one more SecureStore read before it fired. The read still
 * happens *inside* the interceptor — i.e. at request time, not at module load —
 * so a partner who signs in after the app started is authenticated without a
 * reload.
 */
const attachAuth = (target: typeof standardInstance) => {
  target.interceptors.request.use(async (config) => {
    try {
      const accessToken = await AsyncStorageService.getItem(
        STORAGE_KEYS.ACCESS_TOKEN
      );
      if (accessToken) {
        config.headers.Authorization = `Token ${accessToken}`;
      }
    } catch {
      // An unreadable token must not stop the request: a 401 is a clearer
      // signal than a request that never leaves.
    }
    return config;
  });
};

/** The requests that are allowed to 401. A wrong OTP legitimately 401s and its
 *  message belongs on the OTP screen, not in a logout. */
const AUTH_PATHS: string[] = [API_ENDPOINTS.SEND_OTP, API_ENDPOINTS.VERIFY_OTP];

const isAuthPath = (url?: string) =>
  !!url && AUTH_PATHS.some((path) => url.includes(path));

/** One logout per dead token, however many requests discover it at once.
 *  Re-armed by the next successful response, so the session that replaces it
 *  can expire in its turn. */
let handlingUnauthorized = false;

/*
 * A dead token, handled once and centrally.
 *
 * There is no refresh endpoint — the backend issues DRF authtokens — so the
 * only correct answer to a 401 is to drop the credentials and send the partner
 * to login. Screens used to render empty instead, which is what a shift looks
 * like when the token dies halfway through it.
 *
 * Exported because report uploads post multipart through `fetch` and never pass
 * an interceptor; a 401 there is the same dead token and must end the same way.
 */
export const handleUnauthorized = async (url?: string) => {
  if (isAuthPath(url) || handlingUnauthorized) return;
  handlingUnauthorized = true;
  Toast.show({
    type: "error",
    text1: "Session expired",
    text2: "Please sign in again.",
  });
  await clearSessionAndRedirect();
};

const attachUnauthorized = (target: typeof standardInstance) => {
  target.interceptors.response.use(
    (response) => {
      handlingUnauthorized = false;
      return response;
    },
    async (error) => {
      if (error?.response?.status === 401) {
        await handleUnauthorized(error?.config?.url);
      }
      return Promise.reject(error);
    }
  );
};

[standardInstance, chatInstance, fileInstance].forEach((target) => {
  attachAuth(target);
  attachUnauthorized(target);
});

interface DjangoErrorResponse {
  [key: string]: any;
  detail?: string;
  non_field_errors?: string[];
}

const useAxios = <T>(
  url: string,
  showPageLoader: boolean = false,
  useChatInstance: boolean = false
) => {
  
  const [response, setResponse] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showLoader, hideLoader } = useLoading();

  const instance = useMemo(() => {
    return useChatInstance ? chatInstance : standardInstance;
  }, [useChatInstance]);

  const handleError = (error: any): void => {
    // A dead token is announced once, by the 401 interceptor that also
    // redirects. A second toast here would overwrite it with "Invalid token.".
    if (error?.response?.status === 401 && !isAuthPath(error?.config?.url)) {
      return;
    }

    let errorMessage = "Something went wrong";

    try {
      // Check if error has response data (Django error structure)
      if (error?.response?.data) {
        const errorData: DjangoErrorResponse = error.response.data;

        // 1. Check for custom error in "detail" key
        if (errorData.detail) {
          errorMessage =
            typeof errorData.detail === "string"
              ? errorData.detail
              : JSON.stringify(errorData.detail);
        }
        // 2. Check for non-field errors
        else if (
          errorData.non_field_errors &&
          errorData.non_field_errors.length > 0
        ) {
          errorMessage = errorData.non_field_errors[0];
        }
        // 3. Check for field-specific errors
        else {
          const fieldErrors = Object.keys(errorData)
            .filter((key) => key !== "detail" && key !== "non_field_errors")
            .map((key) => {
              const fieldError = errorData[key];
              if (Array.isArray(fieldError)) {
                return `${key}: ${fieldError[0]}`;
              }
              return `${key}: ${fieldError}`;
            });

          if (fieldErrors.length > 0) {
            errorMessage = fieldErrors[0];
          }
        }
      }
      // 4. Check for network/axios errors
      else if (error?.message) {
        if (error.message.includes("Network Error")) {
          errorMessage = "Network error. Please check your connection.";
        } else if (error.message.includes("timeout")) {
          errorMessage = "Request timeout. Please try again.";
        } else {
          errorMessage = error.message;
        }
      }
    } catch (parseError) {
      console.error("Error parsing Django error:", parseError);
      errorMessage = "Something went wrong";
    }

    // Show toast with the extracted error message
    Toast.show({
      type: "error",
      text1: "Error",
      text2: errorMessage
    });
  };

  const requestGET = async (
    params: Record<string, any> = {},
    localUrl?: string
  ): Promise<AxiosResponse<T>> => {
    setIsLoading(true);
    if (showPageLoader) showLoader();
    setError(null);
    setResponse(null);

    try {
      const response = await instance.get(localUrl ? localUrl : url, { params });
      setResponse(response.data);
      return response;
    } catch (error: any) {
      setError(error.message);
      handleError(error);
      return error;
    } finally {
      setIsLoading(false);
      if (showPageLoader) hideLoader();
    }
  };

  const requestPOST = async (
    data: AxiosRequestConfig["data"],
    config: AxiosRequestConfig = {},
    localUrl?: string
  ): Promise<AxiosResponse<T>> => {
    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const response = await instance.post(localUrl ? localUrl : url, data);
      setResponse(response.data);
      return response;
    } catch (error: any) {
      // `error.response` is undefined for anything that never reached the
      // server — a wrong host, no connectivity, a timeout. Reading `.data` off
      // it threw inside the catch, which swallowed the real failure: no toast,
      // no log, the button simply did nothing. Exactly the case the operator
      // most needs told about.
      setError(error.message);
      handleError(error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const requestPOSTFile = async (
    data: AxiosRequestConfig["data"],
    config: AxiosRequestConfig = {}
  ): Promise<AxiosResponse<T>> => {
    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const response = await fileInstance.post(url, data);
      setResponse(response.data);
      return response;
    } catch (error: any) {
      setError(error.message);
      handleError(error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const requestPUT = async (data: any, localUrl?: string): Promise<AxiosResponse<T>> => {
    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const response = await instance.put(localUrl ? localUrl : url, data);
      setResponse(response.data);
      return response;
    } catch (error: any) {
      setError(error.message);
      handleError(error);
      return error;
    } finally {
      setIsLoading(false);
    }
  };

  const requestPATCH = async (
    data: AxiosRequestConfig["data"], 
    localUrl?: string
  ): Promise<AxiosResponse<T>> => {
    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const response = await instance.patch(localUrl ? localUrl : url, data);
      setResponse(response.data);
      return response;
    } catch (error: any) {
      // Same guard as requestPOST: no `response` on a network failure, and
      // reading it threw inside the catch. Every Accept, Reject and
      // Mark-delivered goes through here, so the failure mode was a button
      // that looked like it had worked.
      setError(error.message);
      handleError(error);
      return error;
    } finally {
      setIsLoading(false);
    }
  };

  const requestDELETE = async (localUrl?: string): Promise<AxiosResponse<T>> => {
    setIsLoading(true);
    setError(null);
    setResponse(null);

    try {
      const response = await instance.delete(localUrl ? localUrl : url);
      setResponse(response.data);
      return response;
    } catch (error: any) {
      setError(error.message);
      handleError(error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  return {
    response,
    isLoading,
    error,
    requestGET,
    requestPOST,
    requestPOSTFile,
    requestPUT,
    requestPATCH,
    requestDELETE,
  };
};

export default useAxios;
