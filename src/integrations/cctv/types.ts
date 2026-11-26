export type NvrConnection = { host: string; port: number; protocol: string; username: string; password: string; timeoutMs?: number; timeMode?: "local" | "utc" };

export type DeviceInfo = { deviceName?: string; model?: string; serialNumber?: string; firmwareVersion?: string };

export type NvrCapabilities = {
  deviceInfo: boolean;
  channelList: boolean;
  recordSearch: boolean;
  download: boolean;
  /** Raw hints we could detect, for the admin capability view. */
  notes: string[];
  timeMode?: "local" | "utc";
};

export type RecordingSegment = { trackId: number; startTime: string; endTime: string; playbackURI: string };

export interface HikvisionProviderInterface {
  getDeviceInfo(): Promise<DeviceInfo>;
  detectCapabilities(): Promise<NvrCapabilities>;
  listChannels(): Promise<{ channelNo: number; name: string }[]>;
  searchRecordings(channelNo: number, start: Date, end: Date): Promise<RecordingSegment[]>;
  /** Streams one segment to a file. Throws if the device doesn't allow ISAPI download. */
  downloadSegment(playbackURI: string, destPath: string): Promise<{ bytes: number; contentType: string }>;
}
