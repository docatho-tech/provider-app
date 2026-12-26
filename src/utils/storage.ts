import * as SecureStore from 'expo-secure-store';

class StorageService {
    /**
     * Set the item in the storage
     * @param key 
     * @param value 
     * @returns 
     */
    /**
     * Reads never throw. Android's keystore can refuse to decrypt an entry
     * written by an earlier install of the app, and `getItemAsync` rejects.
     * An unreadable token is the same thing as no token — signed out — and a
     * rejection here used to leave the splash screen up forever, because the
     * caller that hides it awaits this.
     */
    static async getItem(key: string) {
        try {
            return await SecureStore.getItemAsync(key);
        } catch (error) {
            console.log("Could not read", key, "from secure storage", error);
            return null;
        }
    }

    static async setItem(key: string, value: string) {
        return await SecureStore.setItemAsync(key, value);
    }

    static async removeItem(key: string) {
        return await SecureStore.deleteItemAsync(key);
    }
}

export default StorageService;