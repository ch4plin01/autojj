using AutoJJ.Application.Common.Interfaces;
using Hangfire;

namespace AutoJJ.Infrastructure.Queue;

public class HangfireRenderQueue(IBackgroundJobClient jobClient) : IRenderQueue
{
    public Task<string> EnqueueRenderAsync(Guid renderJobId, CancellationToken ct = default)
    {
        var jobId = jobClient.Enqueue<IRenderJobProcessor>(
            p => p.ProcessRenderAsync(renderJobId, CancellationToken.None));
        return Task.FromResult(jobId);
    }

    public Task<string> EnqueueBeatAnalysisAsync(
        Guid projectId,
        string audioStorageKey,
        CancellationToken ct = default)
    {
        var jobId = jobClient.Enqueue<IBeatAnalysisProcessor>(
            p => p.AnalyzeAsync(projectId, audioStorageKey, CancellationToken.None));
        return Task.FromResult(jobId);
    }

    public Task<string> EnqueueSceneAnalysisAsync(
        Guid projectId,
        Guid mediaFileId,
        string videoStorageKey,
        CancellationToken ct = default)
    {
        var jobId = jobClient.Enqueue<ISceneAnalysisProcessor>(
            p => p.AnalyzeAsync(projectId, mediaFileId, videoStorageKey, CancellationToken.None));
        return Task.FromResult(jobId);
    }

    public Task CancelAsync(string jobId, CancellationToken ct = default)
    {
        BackgroundJob.Delete(jobId);
        return Task.CompletedTask;
    }
}

/// <summary>These interfaces are implemented by Python workers via HTTP callbacks.</summary>
public interface IRenderJobProcessor
{
    Task ProcessRenderAsync(Guid renderJobId, CancellationToken ct);
}

public interface IBeatAnalysisProcessor
{
    Task AnalyzeAsync(Guid projectId, string audioStorageKey, CancellationToken ct);
}

public interface ISceneAnalysisProcessor
{
    Task AnalyzeAsync(Guid projectId, Guid mediaFileId, string videoStorageKey, CancellationToken ct);
}
