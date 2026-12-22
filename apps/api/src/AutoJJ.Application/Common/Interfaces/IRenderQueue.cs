namespace AutoJJ.Application.Common.Interfaces;

public interface IRenderQueue
{
    Task<string> EnqueueRenderAsync(Guid renderJobId, CancellationToken ct = default);
    Task<string> EnqueueBeatAnalysisAsync(Guid projectId, string audioStorageKey, CancellationToken ct = default);
    Task<string> EnqueueSceneAnalysisAsync(Guid projectId, Guid mediaFileId, string videoStorageKey, CancellationToken ct = default);
    Task CancelAsync(string jobId, CancellationToken ct = default);
}
