package cn.nga.mobileclient.nativetools

import androidx.core.content.FileProvider

/**
 * Dedicated FileProvider subclass for NGA in-app APK updates so our provider
 * entry never collides with FileProvider declarations from other Expo/RN libraries.
 */
class NgaUpdateFileProvider : FileProvider()
