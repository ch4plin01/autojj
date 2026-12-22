using AutoJJ.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace AutoJJ.Application.Common.Interfaces;

public interface IApplicationDbContext
{
    DbSet<Project> Projects { get; }
    DbSet<MediaFile> MediaFiles { get; }
    DbSet<RenderJob> RenderJobs { get; }
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
