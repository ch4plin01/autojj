using AutoJJ.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using System.Text.Json;

namespace AutoJJ.Infrastructure.Persistence.Configurations;

public class ProjectConfiguration : IEntityTypeConfiguration<Project>
{
    public void Configure(EntityTypeBuilder<Project> builder)
    {
        builder.HasKey(p => p.Id);
        builder.Property(p => p.Title).IsRequired().HasMaxLength(120);
        builder.Property(p => p.Status).HasConversion<string>();
        builder.Property(p => p.BeatAnalysis)
            .HasColumnType("jsonb")
            .HasConversion(
                v => JsonSerializer.Serialize(v, JsonSerializerOptions.Default),
                v => JsonSerializer.Deserialize<BeatAnalysisData>(v, JsonSerializerOptions.Default));
        builder.Property(p => p.ThumbnailKey).HasMaxLength(512);
        builder.OwnsOne(p => p.Timeline, t =>
        {
            t.ToJson();
        });
        builder.HasMany(p => p.MediaFiles)
            .WithOne(m => m.Project)
            .HasForeignKey(m => m.ProjectId)
            .OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(p => p.RenderJobs)
            .WithOne(r => r.Project)
            .HasForeignKey(r => r.ProjectId)
            .OnDelete(DeleteBehavior.Cascade);
        builder.HasIndex(p => p.UserId);
        builder.HasIndex(p => p.UpdatedAt);
    }
}

public class MediaFileConfiguration : IEntityTypeConfiguration<MediaFile>
{
    public void Configure(EntityTypeBuilder<MediaFile> builder)
    {
        builder.HasKey(m => m.Id);
        builder.Property(m => m.FileName).IsRequired().HasMaxLength(255);
        builder.Property(m => m.MimeType).IsRequired().HasMaxLength(100);
        builder.Property(m => m.StorageKey).IsRequired().HasMaxLength(512);
        builder.Property(m => m.Type).HasConversion<string>();
        builder.HasIndex(m => m.ProjectId);
        builder.HasIndex(m => m.StorageKey).IsUnique();
    }
}

public class RenderJobConfiguration : IEntityTypeConfiguration<RenderJob>
{
    public void Configure(EntityTypeBuilder<RenderJob> builder)
    {
        builder.HasKey(r => r.Id);
        builder.Property(r => r.Status).HasConversion<string>();
        builder.Property(r => r.RenderConfigJson).HasColumnType("jsonb");
        builder.HasIndex(r => r.ProjectId);
        builder.HasIndex(r => r.Status);
    }
}
